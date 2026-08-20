import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Interview } from "./Interview";
import type {
  AssessmentState,
  ConversationContext,
  InterviewResponse,
  VoiceResponse,
} from "@/lib/api/contracts";

const state = (problem = "tickets") =>
  ({
    sector: "customer_support",
    problem,
    complete: false,
    status: "interviewing",
  }) as unknown as AssessmentState;
const context = (name: string) =>
  ({
    name,
    phase: "discovery",
    warmup_turns: 1,
    warmup_completed: true,
    recent_turns: [],
  }) satisfies ConversationContext;
const response = (overrides: Partial<VoiceResponse> = {}) =>
  ({
    type: "ready",
    state: state(),
    context: context("Ada"),
    phase: "discovery",
    uncollected_tier2: [],
    completion_statement: "",
    updated_fields: [],
    acknowledgment: null,
    question: "What work does the team do?",
    stop: false,
    status: "interviewing",
    need_type: "missing",
    stop_reason: null,
    ...overrides,
  }) as VoiceResponse;
class MockSocket {
  static instances: MockSocket[] = [];
  static OPEN = 1;
  readyState = 1;
  sent: unknown[] = [];
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  constructor(public url: string) {
    MockSocket.instances.push(this);
  }
  send(v: unknown) {
    this.sent.push(v);
  }
  close() {}
  addEventListener(type: string, fn: (e: Event) => void) {
    if (type === "open") this.onopen = fn;
  }
  removeEventListener() {}

  open() {
    this.onopen?.(new Event("open"));
  }
  message(data: unknown) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}
const initial = { ...response(), type: undefined } as unknown as InterviewResponse;
beforeEach(() => {
  MockSocket.instances = [];
  process.env.NEXT_PUBLIC_VOICE_WS_URL = "wss://voice.example/ws";
  vi.stubGlobal("WebSocket", MockSocket);
  vi.stubGlobal(
    "Audio",
    class {
      onended: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
    },
  );
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:audio") });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("voice interview", () => {
  it("starts from env URL and replaces backend state/context through terminal voice responses", async () => {
    const completed = vi.fn();
    render(<Interview sector="customer_support" initial={initial} onComplete={completed} />);
    const socket = MockSocket.instances[0];
    socket.open();
    expect(socket.url).toBe("wss://voice.example/ws");
    // The interview is started once, by /api/interview/start. A socket that
    // sent "start" would run a second, independent first turn.
    const sent = JSON.parse(String(socket.sent[0]));
    expect(sent.action).toBe("resume");
    expect(sent.state).toEqual(initial.state);
    expect(sent.speak).toContain("What work does the team do?");
    expect(socket.sent.map((m) => JSON.parse(String(m)).action)).not.toContain("start");
    const first = response({
      type: "turn",
      acknowledgment: "Thanks",
      transcript: "We handle tickets",
      question: "How many?",
      state: state("first"),
      context: context("First"),
    });
    socket.message(first);
    expect(await screen.findByText("We handle tickets")).toBeTruthy();
    expect(screen.getByText("Thanks")).toBeTruthy();
    const terminalState = state("terminal");
    const terminal = response({
      type: "turn",
      state: terminalState,
      context: context("Terminal"),
      stop: true,
      question: null,
      completion_statement: "Done",
    });
    socket.message(terminal);
    await waitFor(() => expect(completed).toHaveBeenCalledWith(terminalState));
  });
  it("does not repeat the greeting when the socket resumes the REST interview", async () => {
    render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
    const socket = MockSocket.instances[0];
    socket.open();
    // Faithful to what the OLD server sent: `action:"start"` ran a second,
    // independent first turn, so the "ready" frame carried a fresh greeting
    // and question. Applying that frame is what printed the greeting twice.
    socket.message({
      type: "ready",
      state: initial.state,
      context: initial.context,
      status: "interviewing",
      stop: false,
      acknowledgment: "Hello! I'm here to help you explore how AI can help.",
      question: "What work does the team do?",
      updated_fields: [],
    });
    // Scoped to the transcript: the question also shows as the on-screen
    // heading, which is not a duplicate.
    await waitFor(() =>
      expect(
        within(screen.getByTestId("transcript")).getAllByText("What work does the team do?").length,
      ).toBe(1),
    );
    expect(
      within(screen.getByTestId("transcript")).queryByText(/here to help you explore/),
    ).toBeNull();
  });
  it("shows controlled websocket and microphone errors", async () => {
    render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
    const socket = MockSocket.instances[0];
    socket.open();
    socket.message({ type: "error", message: "speech unavailable" });
    expect((await screen.findByRole("alert")).textContent).toContain("speech unavailable");
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
describe("microphone boundaries", () => {
  it("shows a recoverable message when media devices are unavailable", async () => {
    vi.stubGlobal("navigator", {});
    render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
    const socket = MockSocket.instances[0];
    socket.open();
    socket.message(response());
    await waitFor(() =>
      expect((screen.getByLabelText("Hold to speak") as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.pointerDown(screen.getByLabelText("Hold to speak"));
    expect((await screen.findByRole("alert")).textContent).toContain("not supported");
    expect(screen.getByText("Type instead")).toBeTruthy();
  });
  it("does not send audio when microphone permission is rejected", async () => {
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    vi.stubGlobal("MediaRecorder", class {});
    render(<Interview sector="customer_support" initial={initial} onComplete={vi.fn()} />);
    const socket = MockSocket.instances[0];
    socket.open();
    socket.message(response());
    await waitFor(() =>
      expect((screen.getByLabelText("Hold to speak") as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.pointerDown(screen.getByLabelText("Hold to speak"));
    expect((await screen.findByRole("alert")).textContent).toContain("not granted");
    expect(socket.sent).toHaveLength(1);
  });
});
