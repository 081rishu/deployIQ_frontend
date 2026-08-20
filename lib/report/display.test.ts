import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { figureStatusText, rangeLabel } from "./display";
import { startInterview, sendTextTurn } from "@/lib/api/interview";
import { runAssessment } from "@/lib/api/assessment";
import type { AssessmentState, ConversationContext } from "@/lib/api/contracts";
import type { Figure } from "@/lib/api/contracts";
const figure = (status: Figure["status"], range_semantics: Figure["range_semantics"]): Figure => ({
  key: "x",
  label: "X",
  status,
  value_min: null,
  value_max: null,
  value_text: null,
  unit: "money",
  unit_detail: "",
  currency: null,
  provenance: null,
  provenance_mix: [],
  confidence: null,
  range_semantics,
  source_ids: [],
  citations: [],
  unresolved_source_ids: [],
  derivation: "",
  absence_reason: "not collected",
  flags: [],
  origin_module: "",
});
describe("report trust semantics", () => {
  it("never represents absence as zero", () =>
    expect(figureStatusText(figure("absent", "point"))).toBe("Not provided"));
  it("never represents not-computable values as zero", () =>
    expect(figureStatusText(figure("not_computable", "point"))).toBe("Not computable"));
  it("never calls an envelope a confidence interval", () =>
    expect(rangeLabel(figure("known", "envelope"))).toBe("Calculated envelope"));
});

const state = { sector: "customer_support", problem: "tickets" } as unknown as AssessmentState;
const context = {
  name: null,
  phase: "discovery",
  warmup_turns: 1,
  warmup_completed: true,
  recent_turns: [],
} satisfies ConversationContext;
beforeEach(() => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.com";
});
afterEach(() => vi.unstubAllGlobals());
describe("REST contract clients", () => {
  it("posts the verified start body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await startInterview("customer_support", "tickets");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/api/interview/start",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ sector: "customer_support", problem: "tickets", warm_up: true }),
      }),
    );
  });
  it("posts state, message, and context without reconstruction", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendTextTurn(state, "answer", context);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/api/interview/turn",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ state, message: "answer", context }),
      }),
    );
  });
  it("submits the selected realization and exact state", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await runAssessment(state, "capacity_retained");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/api/assessment/run",
      expect.objectContaining({
        body: JSON.stringify({
          state,
          labor_realization: "capacity_retained",
          labor_realization_source: "user",
          enable_narration: true,
          // "both", not "json": the report screen offers a Markdown download
          // and the backend already renders it, so asking for JSON alone
          // would leave that button with nothing to hand over.
          report_format: "both",
        }),
      }),
    );
  });
  it("surfaces 422 and 500 cleanly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 422 })));
    await expect(startInterview("customer_support", "")).rejects.toThrow("could not be accepted");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 500 })));
    await expect(startInterview("customer_support", "")).rejects.toThrow("could not complete");
  });
});
