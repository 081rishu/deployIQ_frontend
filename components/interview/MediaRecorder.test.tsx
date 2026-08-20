import React, { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Interview } from "./Interview";
import type { AssessmentState, InterviewResponse } from "@/lib/api/contracts";
const state = {
  sector: "customer_support",
  problem: "voice",
  complete: false,
  status: "interviewing",
} as unknown as AssessmentState;
const initial = {
  state,
  context: null,
  phase: null,
  uncollected_tier2: [],
  completion_statement: "",
  updated_fields: [],
  acknowledgment: null,
  question: "Question",
  stop: false,
  status: "interviewing",
  need_type: null,
  stop_reason: null,
} as InterviewResponse;
class Socket {
  static OPEN = 1;
  static current: Socket;
  readyState = 1;
  sent: unknown[] = [];
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  constructor() {
    Socket.current = this;
  }
  send(value: unknown) {
    this.sent.push(value);
  }
  addEventListener(type: string, fn: (e: Event) => void) {
    if (type === "open") this.onopen = fn;
  }
  removeEventListener() {}

  close() {}
  open() {
    this.onopen?.(new Event("open"));
  }
  reply() {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify({ ...initial, type: "ready" }) }),
    );
  }
}
let now = 0;
const hold = async (button: HTMLElement, ms: number) => {
  fireEvent.pointerDown(button);
  now += ms;
  fireEvent.pointerUp(button);
};
beforeEach(() => {
  process.env.NEXT_PUBLIC_VOICE_WS_URL = "wss://voice";
  vi.stubGlobal("WebSocket", Socket);
  now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  // Without this the previous test's tree stays mounted and queries match
  // twice over.
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("starts and stops MediaRecorder then sends captured audio as binary", async () => {
  class Recorder {
    static current: Recorder;
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn(() => {
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
    constructor() {
      Recorder.current = this;
    }
  }
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal(
    "Blob",
    class {
      constructor(_parts: unknown[]) {}
      arrayBuffer() {
        return Promise.resolve(new ArrayBuffer(5));
      }
    },
  );
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  Socket.current.reply();
  const button = await screen.findByLabelText("Hold to speak");
  fireEvent.pointerDown(button);
  await waitFor(() => expect(Recorder.current.start).toHaveBeenCalled());
  now += 1500;
  fireEvent.pointerUp(button);
  await waitFor(() => expect(Recorder.current.stop).toHaveBeenCalled());
  await waitFor(() => expect(Socket.current.sent.some((v) => v instanceof ArrayBuffer)).toBe(true));
});

it("a tap latches recording on, and the next tap ends the turn", async () => {
  class Recorder {
    static current: Recorder;
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn(() => {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
    constructor() {
      Recorder.current = this;
    }
  }
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal(
    "Blob",
    class {
      constructor(_parts: unknown[]) {}
      arrayBuffer() {
        return Promise.resolve(new ArrayBuffer(5));
      }
    },
  );
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  Socket.current.reply();
  const button = await screen.findByLabelText("Hold to speak");

  // A click is ~50ms. This used to start and immediately stop the recorder,
  // producing an empty blob, which is why the button looked inert.
  await hold(button, 50);
  await waitFor(() => expect(Recorder.current.start).toHaveBeenCalled());
  expect(Recorder.current.stop).not.toHaveBeenCalled();
  // The label has to say so, or a latched recording is invisible.
  const stopButton = await screen.findByLabelText("Tap to stop");
  expect(stopButton.textContent).toBe("Tap to stop");

  fireEvent.pointerDown(stopButton);
  await waitFor(() => expect(Recorder.current.stop).toHaveBeenCalled());
  await waitFor(() => expect(Socket.current.sent.some((v) => v instanceof ArrayBuffer)).toBe(true));
});

it("acquires the microphone once and keeps it warm across turns", async () => {
  class Recorder {
    static instances: Recorder[] = [];
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn(() => {
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
    constructor() {
      Recorder.instances.push(this);
    }
  }
  const trackStop = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal(
    "Blob",
    class {
      constructor(_parts: unknown[]) {}
      arrayBuffer() {
        return Promise.resolve(new ArrayBuffer(5));
      }
    },
  );
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  Socket.current.reply();
  const button = await screen.findByLabelText("Hold to speak");

  // Two complete speak turns.
  for (let turn = 0; turn < 2; turn++) {
    fireEvent.pointerDown(button);
    await waitFor(() => expect(Recorder.instances.length).toBe(turn + 1));
    now += 1500;
    fireEvent.pointerUp(button);
    await waitFor(() => expect(Recorder.instances[turn].stop).toHaveBeenCalled());
  }

  // The device is acquired once, at mount. Re-acquiring per turn is what put
  // a getUserMedia delay in front of every answer and clipped its first words.
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  // ...and is not released between turns, which is what made it recur.
  expect(trackStop).not.toHaveBeenCalled();
  // Echo cancellation matters: DeployIQ speaks through the same device's
  // speakers while the microphone is live.
  expect(getUserMedia.mock.calls[0][0]).toMatchObject({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
});

it("switching to typing abandons a latched recording without sending or complaining", async () => {
  class Recorder {
    static current: Recorder;
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn(() => {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
    constructor() {
      Recorder.current = this;
    }
  }
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal(
    "Blob",
    class {
      constructor(_parts: unknown[]) {}
      arrayBuffer() {
        return Promise.resolve(new ArrayBuffer(5));
      }
    },
  );
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  Socket.current.reply();
  const sentBefore = Socket.current.sent.length;

  // Tap to latch recording on, then change your mind and type instead.
  await hold(await screen.findByLabelText("Hold to speak"), 50);
  await waitFor(() => expect(Recorder.current.start).toHaveBeenCalled());
  fireEvent.click(screen.getByText("Type instead"));

  // The recorder is released rather than left running...
  await waitFor(() => expect(Recorder.current.stop).toHaveBeenCalled());
  // ...the abandoned audio is not sent...
  expect(Socket.current.sent.length).toBe(sentBefore);
  // ...and the user is not told we "did not catch" something they never sent.
  expect(screen.queryByRole("alert")).toBeNull();
});

it("pausing is reversible and stops listening while it lasts", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  Socket.current.reply();

  const speak = await screen.findByLabelText("Hold to speak");
  await waitFor(() => expect((speak as HTMLButtonElement).disabled).toBe(false));

  // Pausing must not be a one-way door: the control that enters the state has
  // to be the one that leaves it.
  fireEvent.click(screen.getByText("Pause"));
  const resume = await screen.findByText("Resume interview");
  expect((screen.getByLabelText("Hold to speak") as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(resume);
  await waitFor(() => expect(screen.getByText("Pause")).toBeTruthy());
  await waitFor(() =>
    expect((screen.getByLabelText("Hold to speak") as HTMLButtonElement).disabled).toBe(false),
  );
});

it("under StrictMode the recorder never gets a stream whose tracks were stopped", async () => {
  class Recorder {
    static current: Recorder | null = null;
    static builtOn: { __id: number } | null = null;
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start = vi.fn();
    stop = vi.fn();
    constructor(source: unknown) {
      Recorder.current = this;
      Recorder.builtOn = source as { __id: number };
    }
  }
  // StrictMode calls getUserMedia twice. In a browser the SECOND call often
  // resolves first, because the device is already open by then — that is the
  // interleaving that used to leave a stopped stream published as the live
  // one. Resolution order is controlled here so the test exercises it rather
  // than whichever order the mock happens to produce.
  const tracks: Array<{ id: number; stopped: boolean }> = [];
  const resolvers: Array<() => void> = [];
  const getUserMedia = vi.fn().mockImplementation(() => {
    const track = { id: tracks.length, stopped: false };
    tracks.push(track);
    const streamObj = {
      __id: track.id,
      getTracks: () => [{ stop: () => (track.stopped = true) }],
    };
    return new Promise((resolve) => resolvers.push(() => resolve(streamObj)));
  });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", Recorder);

  render(
    <StrictMode>
      <Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />
    </StrictMode>,
  );
  await waitFor(() => expect(resolvers.length).toBe(2));
  // Second acquisition wins the race, first arrives late.
  resolvers[1]();
  await Promise.resolve();
  resolvers[0]();
  await waitFor(() => expect(tracks.filter((t) => t.stopped).length).toBeGreaterThan(0));

  Socket.current.open();
  Socket.current.reply();
  const button = await screen.findByLabelText("Hold to speak");
  fireEvent.pointerDown(button);
  await waitFor(() => expect(Recorder.current?.start).toHaveBeenCalled());

  // Whichever stream the recorder was built on, its tracks must still be live.
  // Recording on a stopped stream yields an empty blob however long the user
  // speaks, which is exactly what "the voice isn't going through" looked like.
  const usedId = Recorder.builtOn!.__id;
  expect(tracks[usedId].stopped).toBe(false);
});

it("speaks the reply locally when the deployment has no speech provider", async () => {
  const spoken: string[] = [];
  let cancels = 0;
  class Utterance {
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    rate = 1;
    constructor(public text: string) {}
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", {
    speaking: false,
    cancel: () => {
      cancels += 1;
    },
    speak: (u: Utterance) => {
      spoken.push(u.text);
      u.onend?.();
    },
  });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
  Socket.current.open();
  // A turn with no audio: Groq gates its speech model, Gemini has none.
  Socket.current.onmessage?.(
    new MessageEvent("message", {
      data: JSON.stringify({
        ...initial,
        type: "turn",
        acknowledgment: "Got it.",
        question: "How many tickets a month?",
        speech_unavailable: true,
      }),
    }),
  );
  await waitFor(() => expect(spoken.length).toBe(1));
  expect(spoken[0]).toContain("How many tickets a month?");
  expect(spoken[0]).toContain("Got it.");

  // Starting to speak must cut the reply off, or the microphone records
  // DeployIQ talking over the user.
  const before = cancels;
  fireEvent.pointerDown(await screen.findByLabelText("Hold to speak"));
  await waitFor(() => expect(cancels).toBeGreaterThan(before));
});
