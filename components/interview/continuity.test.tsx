import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Interview } from "./Interview";
import type {
  AssessmentState,
  ConversationContext,
  InterviewResponse,
  VoiceResponse,
} from "@/lib/api/contracts";
const a = {
  sector: "customer_support",
  problem: "A",
  complete: false,
  status: "interviewing",
} as unknown as AssessmentState;
const b = {
  sector: "customer_support",
  problem: "B",
  complete: false,
  status: "clarifying",
} as unknown as AssessmentState;
const ca = {
  name: "A",
  phase: "discovery",
  warmup_turns: 1,
  warmup_completed: true,
  recent_turns: [],
} satisfies ConversationContext;
const cb = {
  name: "B",
  phase: "clarification",
  warmup_turns: 2,
  warmup_completed: true,
  recent_turns: [],
} satisfies ConversationContext;
class Socket {
  static value: Socket;
  readyState = 1;
  static OPEN = 1;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  constructor() {
    Socket.value = this;
  }
  send() {}
  close() {}
  addEventListener(type: string, fn: (e: Event) => void) {
    if (type === "open") this.onopen = fn;
  }
  removeEventListener() {}

  open() {
    this.onopen?.(new Event("open"));
  }
  reply(v: VoiceResponse) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(v) }));
  }
}
const base = (state: AssessmentState, context: ConversationContext): InterviewResponse => ({
  state,
  context,
  phase: "discovery",
  uncollected_tier2: [],
  completion_statement: "",
  updated_fields: [],
  acknowledgment: null,
  question: "Q",
  stop: false,
  status: "interviewing",
  need_type: null,
  stop_reason: null,
});
beforeEach(() => {
  process.env.NEXT_PUBLIC_VOICE_WS_URL = "wss://voice";
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api";
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => vi.unstubAllGlobals());
it("carries latest backend state and context from voice through two text turns", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(base(b, cb)), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(base(a, ca)), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<Interview sector="customer_support" initial={base(a, ca)} onComplete={vi.fn()} />);
  Socket.value.open();
  Socket.value.reply({ ...base(a, ca), type: "ready" });
  fireEvent.click(screen.getByText("Type instead"));
  fireEvent.change(screen.getByLabelText("Your response"), { target: { value: "one" } });
  fireEvent.click(screen.getByText("Send"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
    state: a,
    context: ca,
    message: "one",
  });
  fireEvent.change(screen.getByLabelText("Your response"), { target: { value: "two" } });
  fireEvent.click(screen.getByText("Send"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toMatchObject({
    state: b,
    context: cb,
    message: "two",
  });
});
