import { api } from "./client";
import type { AssessmentResponse, AssessmentState } from "./contracts";
export const runAssessment = (
  state: AssessmentState,
  labor_realization: "cost_eliminated" | "capacity_retained",
) =>
  api<AssessmentResponse>("/api/assessment/run", {
    state,
    labor_realization,
    labor_realization_source: "user",
    enable_narration: true,
    report_format: "json",
  });
