import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { AssessmentState, InterviewResponse } from "@/lib/api/contracts";
const terminal = {
  sector: "customer_support",
  problem: "TERMINAL-ONLY",
  geography: "india",
  complete: true,
  status: "ready",
} as unknown as AssessmentState;
const { start, run } = vi.hoisted(() => ({
  start: vi.fn(),
  run: vi.fn().mockResolvedValue({
    report_json: {
      mode: "full",
      sections: [],
      manifest: {
        sector: "customer_support",
        generated_at: "",
        currency: null,
        labor_realization: null,
        labor_realization_source: "user",
        llm_used_for: [],
        figure_ledger: [],
      },
    },
  }),
}));
vi.mock("@/lib/api/interview", () => ({ startInterview: start }));
vi.mock("@/lib/api/assessment", () => ({ runAssessment: run }));
vi.mock("@/components/interview/Interview", () => ({
  Interview: ({ onComplete }: { onComplete: (s: AssessmentState) => void }) => (
    <button onClick={() => onComplete(terminal)}>Terminal voice</button>
  ),
}));
import Home from "./page";
it("submits the exact terminal voice state with the explicitly selected labor policy", async () => {
  start.mockResolvedValue({
    state: terminal,
    context: null,
    phase: null,
    uncollected_tier2: [],
    completion_statement: "Complete",
    updated_fields: [],
    acknowledgment: null,
    question: "Q",
    stop: false,
    status: "interviewing",
    need_type: null,
    stop_reason: null,
  } satisfies InterviewResponse);
  render(<Home />);
  fireEvent.click(screen.getByText("Start assessment"));
  await screen.findByText("Terminal voice");
  fireEvent.click(screen.getByText("Terminal voice"));
  fireEvent.click(await screen.findByText("Continue to analysis"));
  fireEvent.click(screen.getByText("Cost eliminated"));
  fireEvent.click(screen.getByText("Generate assessment"));
  await waitFor(() => expect(run).toHaveBeenCalledWith(terminal, "cost_eliminated"));
});
