"use client";
import { useEffect, useRef, useState } from "react";
import { sendTextTurn } from "@/lib/api/interview";
import type {
  ConversationContext,
  InterviewResponse,
  AssessmentState,
  Sector,
  VoiceResponse,
} from "@/lib/api/contracts";

type VoiceState =
  | "connecting"
  | "ready"
  | "listening"
  | "processing"
  | "speaking"
  | "completed"
  | "error"
  | "disconnected";
type Turn = { speaker: "You" | "DeployIQ"; text: string };
function decodeAudio(data: string, format = "mp3") {
  const bin = atob(data),
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  // The container is whatever the provider produced — Groq's Orpheus returns
  // WAV, OpenAI mp3 — so the server sends it rather than the client guessing.
  const mime =
    ({ wav: "audio/wav", opus: "audio/ogg", flac: "audio/flac" } as Record<string, string>)[
      format
    ] ?? "audio/mpeg";
  return new Blob([bytes], { type: mime });
}
export function Interview({
  sector,
  initial,
  onComplete,
}: {
  sector: Sector;
  initial: InterviewResponse;
  onComplete: (state: AssessmentState) => void;
}) {
  const [state, setState] = useState(initial.state),
    [context, setContext] = useState<ConversationContext | null>(initial.context),
    [question, setQuestion] = useState(initial.question),
    [mode, setMode] = useState<"voice" | "text">("voice"),
    [voice, setVoice] = useState<VoiceState>("connecting"),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [listenMode, setListenMode] = useState<"idle" | "latched">("idle"),
    [paused, setPaused] = useState(false),
    [micReady, setMicReady] = useState(false),
    [turns, setTurns] = useState<Turn[]>(() => [
      ...(initial.acknowledgment
        ? [{ speaker: "DeployIQ" as const, text: initial.acknowledgment }]
        : []),
      ...(initial.question ? [{ speaker: "DeployIQ" as const, text: initial.question }] : []),
    ]);
  const ws = useRef<WebSocket | null>(null),
    recorderRef = useRef<MediaRecorder | null>(null),
    chunksRef = useRef<Blob[]>([]),
    player = useRef<HTMLAudioElement | null>(null),
    pointerHeld = useRef(false),
    // The microphone is acquired ONCE and held for the whole interview.
    // getUserMedia takes 100-500ms; doing it inside the press handler meant
    // recording began after the user had already started talking, so the
    // opening words of every answer were never captured and the transcript
    // came back mangled. Holding the promise makes a press effectively
    // instant once the device is warm.
    mic = useRef<Promise<MediaStream> | null>(null),
    // The resolved stream. Reading it synchronously is the point: awaiting
    // inside the press handler left a window in which pointerup arrived
    // before the recorder existed, so the release was silently dropped and
    // the button appeared dead.
    stream = useRef<MediaStream | null>(null),
    pressStarted = useRef(0),
    latched = useRef(false),
    cancelRecordingRef = useRef<(() => void) | null>(null),
    pendingTap = useRef(false);
  // Keeps the latest state reachable from websocket callbacks. The effect
  // below runs once, so anything it closes over is frozen at mount; reading
  // `state` there would test the interview as it was on turn one.
  const stateRef = useRef(initial.state);
  stateRef.current = state;

  // The interview should speak even when no provider will synthesize for it.
  // Groq gates its speech model behind terms acceptance and Gemini exposes
  // none over the OpenAI-compatible endpoint, so a free-tier deployment has
  // no server voice at all. The browser has had one all along: it costs
  // nothing, needs no key, starts instantly, and saves ~150KB of mp3 per turn
  // on the socket. Server audio still wins when it is there, because a
  // consistent voice beats whatever the operating system happens to provide.
  const speakLocally = (text: string, done: () => void) => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth || !text.trim()) {
      done();
      return;
    }
    try {
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.onend = done;
      utterance.onerror = done;
      setVoice("speaking");
      synth.speak(utterance);
      // Some browsers never fire onend for a long utterance. Without a
      // ceiling the UI would sit on "speaking" and the mic would stay
      // disabled, which is worse than cutting the voice short.
      window.setTimeout(
        () => {
          if (synth.speaking) synth.cancel();
          done();
        },
        Math.min(60000, 2500 + text.length * 90),
      );
    } catch {
      done();
    }
  };

  const stopSpeaking = () => {
    player.current?.pause();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  };

  const playAudio = (
    b64: string | undefined,
    done: () => void,
    fallbackText = "",
    format = "mp3",
  ) => {
    if (!b64) {
      speakLocally(fallbackText, done);
      return;
    }
    setVoice("speaking");
    const audio = new Audio(URL.createObjectURL(decodeAudio(b64, format)));
    player.current = audio;
    audio.onended = done;
    // A server voice that will not play is not a reason to go silent.
    void audio.play().catch(() => speakLocally(fallbackText, done));
  };

  const apply = (r: InterviewResponse | VoiceResponse) => {
    setError("");
    setState(r.state);
    setContext(r.context);
    setQuestion(r.question);
    const voiceResponse = "type" in r ? r : undefined;
    const transcript = voiceResponse?.transcript;
    if (transcript) setTurns((t) => [...t, { speaker: "You", text: transcript }]);
    if (r.acknowledgment) setTurns((t) => [...t, { speaker: "DeployIQ", text: r.acknowledgment! }]);
    if (r.question) setTurns((t) => [...t, { speaker: "DeployIQ", text: r.question! }]);
    playAudio(
      voiceResponse?.audio,
      () => setVoice(r.stop ? "completed" : "ready"),
      [r.acknowledgment, r.question].filter(Boolean).join(" "),
      voiceResponse?.audio_format,
    );
    if (r.stop) onComplete(r.state);
  };
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    // StrictMode runs this setup, its cleanup, then the setup again. The
    // cleanup used to stop the tracks of the very stream it had just acquired,
    // and whether stream.current ended up pointing at the live stream or the
    // killed one came down to promise ordering. A MediaRecorder built on a
    // stream with ended tracks emits no data at all, so the user could speak
    // for as long as they liked and the blob came back empty.
    let cancelled = false;
    let acquired: MediaStream | null = null;
    // Echo cancellation matters here specifically: DeployIQ's own replies play
    // through the speakers while the microphone is live.
    const pending = navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      })
      .then((s) => {
        acquired = s;
        if (cancelled) {
          // This effect instance is already gone; release rather than publish.
          s.getTracks().forEach((t) => t.stop());
          throw new Error("microphone acquisition superseded");
        }
        stream.current = s;
        setMicReady(true);
        return s;
      });
    mic.current = pending;
    // Surface nothing yet: a refused permission should be reported when the
    // user actually tries to speak, not as a banner before they have acted.
    pending.catch(() => {
      if (mic.current === pending) mic.current = null;
    });
    return () => {
      cancelled = true;
      if (acquired) {
        acquired.getTracks().forEach((t) => t.stop());
        // Never leave a dead stream published as the live one.
        if (stream.current === acquired) {
          stream.current = null;
          setMicReady(false);
        }
      }
      if (mic.current === pending) mic.current = null;
    };
  }, []);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_VOICE_WS_URL;
    if (!url) {
      setError("Voice service URL has not been configured.");
      setVoice("error");
      return;
    }
    // React StrictMode mounts, cleans up, then remounts in development. The
    // cleanup used to close a socket that was still CONNECTING, which surfaced
    // as "closed before the connection is established" and flashed a genuine
    // error banner at the user for a socket nobody was using.
    const initialSpeech = [initial.acknowledgment, initial.question].filter(Boolean).join(" ");
    let cancelled = false;
    const socket = new WebSocket(url);
    ws.current = socket;
    socket.onopen = () => {
      if (cancelled) return;
      setVoice("ready");
      // Sent as `speak` for server synthesis, and reused locally when the
      // deployment has no speech provider.
      // RESUME, not start. /api/interview/start has already run turn one and
      // its greeting is on screen; `start` here would run a second, unrelated
      // interview and duplicate every line of it. `speak` is only what the
      // server said on that turn, sent back for text-to-speech.
      socket.send(
        JSON.stringify({
          action: "resume",
          state: initial.state,
          context: initial.context,
          speak: [initial.acknowledgment, initial.question].filter(Boolean).join(" "),
        }),
      );
    };
    socket.onerror = () => {
      if (cancelled) return;
      setError("Voice connection could not be established. You can continue by typing.");
      setVoice("error");
    };
    socket.onclose = () => {
      if (cancelled) return;
      if (!stateRef.current.complete) setVoice("disconnected");
    };
    socket.onmessage = (event) => {
      if (cancelled) return;
      try {
        const raw = JSON.parse(String(event.data));
        if (raw.type === "error")
          throw new Error(
            raw.request_id
              ? `${raw.message || "Voice service error"} Reference: ${raw.request_id}.`
              : raw.message || "Voice service error",
          );
        if (raw.type === "pong") return;
        if (raw.type === "turn_error") {
          // The turn failed but the interview did not. Return to ready so the
          // answer can simply be given again, instead of stranding the user
          // in an error state with the speak button disabled.
          setError(String(raw.message || "That answer could not be processed."));
          setVoice("ready");
          setListenMode("idle");
          return;
        }
        if (raw.type === "ready") {
          // Resume acknowledgement. The state is the one we sent and the
          // greeting is already rendered, so play the audio and stop there —
          // re-applying it is what produced the duplicate transcript.
          playAudio(raw.audio, () => setVoice("ready"), initialSpeech, raw.audio_format);
          return;
        }
        if (raw.type !== "turn") throw new Error("Unexpected voice response.");
        apply(raw as VoiceResponse);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "The voice service returned an unexpected response.",
        );
        setVoice("error");
      }
    };
    return () => {
      cancelled = true;
      if (socket.readyState === WebSocket.OPEN) socket.close();
      // Still connecting: closing now throws the console error above, so wait
      // for the handshake and shut it down the moment it opens.
      else socket.addEventListener("open", () => socket.close());
    };
    // Mount-once by design: one socket per interview. Everything read here
    // is either a mount-time prop (`initial.*`, deliberately the turn-one
    // values the resume frame must carry) or reached through stateRef, which
    // is what keeps the callbacks from going stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A press shorter than this is a tap, not a hold. Tapping latches
  // recording on so the next tap ends it; holding still works as before.
  // Without this, a click started and stopped the recorder inside a few
  // milliseconds and produced an empty blob, which read as a dead button.
  const HOLD_MS = 400;

  // Abandon a recording without sending or complaining. Switching to typing
  // mid-recording used to leave the recorder running and then surface "we did
  // not catch that" for audio the user never intended to send.
  useEffect(
    () => () => {
      if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    },
    [],
  );

  const cancelRecording = () => {
    pointerHeld.current = false;
    latched.current = false;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    setListenMode("idle");
    if (recorder && recorder.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    chunksRef.current = [];
  };

  cancelRecordingRef.current = cancelRecording;

  const stopRecording = () => {
    pointerHeld.current = false;
    latched.current = false;
    const recorder = recorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
  };

  const releasePress = () => {
    pointerHeld.current = false;
    // Released before the hold threshold: keep recording and wait for the
    // next tap. The label switches to "Tap to stop" so this is not a guess.
    if (Date.now() - pressStarted.current < HOLD_MS) {
      if (recorderRef.current?.state === "recording") {
        latched.current = true;
        setListenMode("latched");
        return;
      }
      // The device has not arrived yet. Remember the tap so the recorder
      // latches when it does, instead of being stopped the instant it starts.
      pendingTap.current = true;
      return;
    }
    stopRecording();
  };

  const buildRecorder = (source: MediaStream) => {
    const mimeType = MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "";
    const recorder = mimeType ? new MediaRecorder(source, { mimeType }) : new MediaRecorder(source);
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      // The stream is NOT stopped here. Releasing the device after every turn
      // meant paying the acquisition delay again on the next one.
      setListenMode("idle");
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      if (blob.size < 2000) {
        setError(
          "We did not catch that — hold the button while you speak, or tap it once to start and again when you have finished.",
        );
        setVoice("ready");
        return;
      }
      setVoice("processing");
      const buffer = await blob.arrayBuffer();
      if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(buffer);
      else {
        setError("Voice connection was lost. Please type instead.");
        setVoice("disconnected");
      }
    };
    recorder.start();
    setVoice("listening");
  };

  useEffect(() => {
    // pointerup can land off the button if capture is lost, which previously
    // left the recorder running with no way to end the turn.
    const onUp = () => {
      if (pointerHeld.current) releasePress();
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  });

  useEffect(() => () => cancelRecordingRef.current?.(), []);

  const startRecording = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // Clear the previous turn's complaint. A "we did not catch that" from one
    // mistimed tap used to sit on screen for the rest of the session.
    setError("");
    // Stop the reply mid-sentence when the user starts talking, or the
    // microphone records DeployIQ's own voice back into the answer.
    stopSpeaking();
    // Already recording because a previous tap latched it: this tap ends it.
    if (latched.current) {
      stopRecording();
      return;
    }
    pointerHeld.current = true;
    pressStarted.current = Date.now();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is not supported in this browser. Please type instead.");
      return;
    }
    // Warm device: no await, so there is no window in which a release can be
    // dropped. Only a failed mount-time acquisition takes the async path.
    if (stream.current) {
      try {
        pendingTap.current = false;
        buildRecorder(stream.current);
      } catch {
        setError("The microphone could not be started. You can continue by typing.");
        setVoice("ready");
      }
      return;
    }
    void (async () => {
      try {
        if (!mic.current) {
          mic.current = navigator.mediaDevices
            .getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: 1,
              },
            })
            .then((s) => {
              stream.current = s;
              return s;
            });
        }
        buildRecorder(await mic.current);
        // The press may already be over by the time the device arrives.
        if (pendingTap.current) {
          pendingTap.current = false;
          latched.current = true;
          setListenMode("latched");
        } else if (!pointerHeld.current && !latched.current) {
          stopRecording();
        }
      } catch {
        mic.current = null;
        setError(
          "Microphone access was not granted. Allow it and try again, or continue by typing.",
        );
        setVoice("ready");
      }
    })();
  };

  const textTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    const spoken = message;
    setError("");
    setTurns((t) => [...t, { speaker: "You", text: spoken }]);
    setMessage("");
    try {
      const r = await sendTextTurn(state, spoken, context);
      apply(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to continue the interview.");
    }
  };
  return (
    <main className="mx-auto flex h-[100dvh] max-w-4xl flex-col px-5 py-5">
      <header className="flex shrink-0 justify-between">
        <b>DeployIQ</b>
        <span className="text-sm text-[var(--muted)]">
          Assessment · {sector === "customer_support" ? "Customer Support" : "Document Processing"}
        </span>
      </header>
      <section className="mt-5 flex min-h-0 flex-1 flex-col rounded-3xl bg-white p-5 shadow-sm ring-1 ring-[var(--line)] md:p-7">
        <div className="flex max-h-[45%] shrink flex-col items-center justify-center overflow-y-auto py-4 text-center">
          <div
            className={`pulse mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[var(--brand-soft)] text-3xl text-[var(--brand)]`}
          >
            ◉
          </div>
          <p
            aria-live="polite"
            className="mt-4 text-sm font-semibold uppercase tracking-[.14em] text-[var(--brand)]"
          >
            {paused
              ? "paused"
              : voice === "ready" && !micReady
                ? "preparing microphone"
                : voice.replace("_", " ")}
          </p>
          <p className="mt-2 text-xs text-[var(--muted)]">
            {paused
              ? "Paused — resume when you are ready"
              : voice === "ready" && !micReady
                ? "Getting the microphone ready — you can start typing instead"
                : voice === "listening"
                  ? listenMode === "latched"
                    ? "Recording — tap the button again when you have finished"
                    : "Recording — release when you have finished"
                  : voice === "processing"
                    ? "Processing your response"
                    : voice === "speaking"
                      ? "DeployIQ is speaking"
                      : "Take your time"}
          </p>
          <h1 className="mx-auto mt-3 max-w-2xl text-2xl font-semibold leading-tight md:text-3xl">
            {question ?? "We’re ready when you are."}
          </h1>
        </div>
        {error && (
          <div
            role="alert"
            className="mt-4 shrink-0 rounded-lg bg-[#fff4f4] p-4 text-sm text-[var(--danger)]"
          >
            {error}
          </div>
        )}
        <div
          aria-live="polite"
          data-testid="transcript"
          className="mt-4 min-h-[7rem] flex-1 space-y-4 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          {turns.map((t, i) => (
            <div key={i} className={t.speaker === "You" ? "text-right" : ""}>
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                {t.speaker}
              </span>
              <p
                className={
                  t.speaker === "You"
                    ? "ml-auto mt-1 max-w-[80%] rounded-xl bg-[var(--brand)] p-3 text-white"
                    : "mt-1 max-w-[80%]"
                }
              >
                {t.text}
              </p>
            </div>
          ))}
        </div>
        {mode === "voice" ? (
          <div className="mt-4 flex shrink-0 flex-wrap items-center justify-center gap-3">
            <button
              aria-label={listenMode === "latched" ? "Tap to stop" : "Hold to speak"}
              onPointerDown={startRecording}
              onPointerUp={releasePress}
              onPointerCancel={releasePress}
              disabled={paused || (voice !== "ready" && voice !== "listening")}
              className="rounded-full bg-[var(--brand)] px-6 py-3 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {listenMode === "latched" ? "Tap to stop" : "Hold to speak"}
            </button>
            <button
              onClick={() => {
                cancelRecording();
                setMode("text");
              }}
              className="rounded-full border border-[var(--line)] px-5 py-3"
            >
              Type instead
            </button>
          </div>
        ) : (
          <form onSubmit={textTurn} className="mt-4 flex shrink-0 gap-2">
            <label className="sr-only" htmlFor="message">
              Your response
            </label>
            <input
              id="message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-[var(--line)] px-4"
              placeholder="Type your response"
            />
            <button className="rounded-lg bg-[var(--brand)] px-5 py-3 text-white">Send</button>
            <button
              type="button"
              onClick={() => setMode("voice")}
              className="rounded-lg border px-4"
            >
              Use voice
            </button>
          </form>
        )}
        <div className="mt-4 flex shrink-0 justify-between border-t pt-4">
          <button
            onClick={() => {
              if (!paused) cancelRecording();
              setPaused((p) => !p);
            }}
            className="text-sm text-[var(--muted)]"
          >
            {paused ? "Resume interview" : "Pause"}
          </button>
          <button onClick={() => onComplete(state)} className="text-sm text-[var(--muted)]">
            End interview
          </button>
        </div>
      </section>
    </main>
  );
}
