import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
beforeEach(() => {
  process.env.NEXT_PUBLIC_VOICE_WS_URL = "wss://voice";
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => vi.unstubAllGlobals());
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
  fireEvent.pointerUp(button);
  await waitFor(() => expect(Recorder.current.stop).toHaveBeenCalled());
  await waitFor(() => expect(Socket.current.sent.some((v) => v instanceof ArrayBuffer)).toBe(true));
});
