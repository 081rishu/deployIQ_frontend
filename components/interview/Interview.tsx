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
  | "paused"
  | "completed"
  | "error"
  | "disconnected";
type Turn = { speaker: "You" | "DeployIQ"; text: string };
function decodeAudio(data: string) {
  const bin = atob(data),
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: "audio/mpeg" });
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
    pointerHeld = useRef(false);
  const apply = (r: InterviewResponse | VoiceResponse) => {
    setState(r.state);
    setContext(r.context);
    setQuestion(r.question);
    const voiceResponse = "type" in r ? r : undefined;
    const transcript = voiceResponse?.transcript;
    if (transcript) setTurns((t) => [...t, { speaker: "You", text: transcript }]);
    if (r.acknowledgment) setTurns((t) => [...t, { speaker: "DeployIQ", text: r.acknowledgment! }]);
    if (r.question) setTurns((t) => [...t, { speaker: "DeployIQ", text: r.question! }]);
    if (voiceResponse?.audio) {
      setVoice("speaking");
      const audio = new Audio(URL.createObjectURL(decodeAudio(voiceResponse.audio)));
      player.current = audio;
      audio.onended = () => setVoice(r.stop ? "completed" : "ready");
      void audio.play().catch(() => setVoice(r.stop ? "completed" : "ready"));
    } else setVoice(r.stop ? "completed" : "ready");
    if (r.stop) onComplete(r.state);
  };
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_VOICE_WS_URL;
    if (!url) {
      setError("Voice service URL has not been configured.");
      setVoice("error");
      return;
    }
    const socket = new WebSocket(url);
    ws.current = socket;
    socket.onopen = () => {
      setVoice("ready");
      socket.send(JSON.stringify({ action: "start", sector, problem: state.problem }));
    };
    socket.onerror = () => {
      setError("Voice connection could not be established. You can continue by typing.");
      setVoice("error");
    };
    socket.onclose = () => {
      if (!state.complete) setVoice("disconnected");
    };
    socket.onmessage = (event) => {
      try {
        const raw = JSON.parse(String(event.data));
        if (raw.type === "error")
          throw new Error(
            raw.request_id
              ? `${raw.message || "Voice service error"} Reference: ${raw.request_id}.`
              : raw.message || "Voice service error",
          );
        if (raw.type === "pong") return;
        if (raw.type !== "ready" && raw.type !== "turn")
          throw new Error("Unexpected voice response.");
        apply(raw as VoiceResponse);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "The voice service returned an unexpected response.",
        );
        setVoice("error");
      }
    };
    return () => socket.close();
  }, []);
  const stopRecording = () => {
    pointerHeld.current = false;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };
  const startRecording = async (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointerHeld.current = true;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is not supported in this browser. Please type instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 2000) {
          setError(
            "We could not capture enough audio. Hold the microphone a little longer or type your response.",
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
      if (!pointerHeld.current) recorder.stop();
    } catch {
      setError("Microphone access was not granted. You can continue by typing.");
      setVoice("paused");
    }
  };
  const textTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    const spoken = message;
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
    <main className="mx-auto min-h-screen max-w-4xl px-5 py-7">
      <header className="flex justify-between">
        <b>DeployIQ</b>
        <span className="text-sm text-[var(--muted)]">
          Assessment · {sector === "customer_support" ? "Customer Support" : "Document Processing"}
        </span>
      </header>
      <section className="mt-10 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-[var(--line)] md:p-10">
        <div className="flex min-h-[22rem] flex-col items-center justify-center text-center">
          <div
            className={`pulse mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[var(--brand-soft)] text-3xl text-[var(--brand)]`}
          >
            ◉
          </div>
          <p
            aria-live="polite"
            className="mt-4 text-sm font-semibold uppercase tracking-[.14em] text-[var(--brand)]"
          >
            {voice.replace("_", " ")}
          </p>
          <p className="mt-2 text-xs text-[var(--muted)]">
            {voice === "listening"
              ? "Your turn — hold to speak"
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
            className="mt-6 rounded-lg bg-[#fff4f4] p-4 text-sm text-[var(--danger)]"
          >
            {error}
          </div>
        )}
        <div
          aria-live="polite"
          className="mt-8 max-h-[26rem] space-y-4 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:mt-0"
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
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              aria-label="Hold to speak"
              onPointerDown={startRecording}
              onPointerUp={stopRecording}
              onPointerCancel={stopRecording}
              onPointerLeave={stopRecording}
              disabled={voice !== "ready" && voice !== "listening"}
              className="rounded-full bg-[var(--brand)] px-6 py-3 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Hold to speak
            </button>
            <button
              onClick={() => setMode("text")}
              className="rounded-full border border-[var(--line)] px-5 py-3"
            >
              Type instead
            </button>
          </div>
        ) : (
          <form onSubmit={textTurn} className="mt-7 flex gap-2">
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
        <div className="mt-8 flex justify-between border-t pt-5">
          <button onClick={() => setVoice("paused")} className="text-sm text-[var(--muted)]">
            Pause
          </button>
          <button onClick={() => onComplete(state)} className="text-sm text-[var(--muted)]">
            End interview
          </button>
        </div>
      </section>
    </main>
  );
}
