import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReportView } from "./ReportView";
import type { ReportJson } from "@/lib/api/contracts";
const report = (mode: ReportJson["mode"]): ReportJson => ({
  mode,
  refusal_reason: mode === "refused" ? "Evidence was insufficient" : "",
  manifest: {
    generated_at: "",
    sector: "customer_support",
    currency: "INR",
    labor_realization: null,
    labor_realization_source: "unset",
    llm_used_for: [],
    figure_ledger: [],
  },
  sections: [
    {
      key: "executive_summary",
      number: 1,
      title: "Executive Summary",
      layer: 1,
      statements: [
        {
          text: "Assessment findings",
          origin: "code",
          source_statement: null,
          guard_notes: [],
          verbatim_from: null,
        },
      ],
      figures: [
        {
          key: "cost",
          label: "Current cost",
          status: mode === "partial" ? "absent" : "known",
          value_min: 100,
          value_max: 200,
          value_text: null,
          unit: "money",
          unit_detail: "",
          currency: "INR",
          provenance: "derived",
          provenance_mix: [],
          confidence: null,
          range_semantics: "envelope",
          source_ids: [],
          citations: [
            {
              evidence_id: "source-1",
              source: "Registry",
              source_url: null,
              as_of: "",
              geography: "",
              verification: "primary_document",
              provenance: "sourced",
              registry: "benchmark",
              note: "",
            },
          ],
          unresolved_source_ids: [],
          derivation: "Backend calculation",
          absence_reason: "Not collected",
          flags: [],
          origin_module: "",
        },
      ],
      tables: [],
      gaps: [],
      notes: [],
      audit_notes: [],
      drivers: [],
      validation_items: [],
    },
  ],
});
describe("report modes and trust display", () => {
  it("renders full canonical content with backend currency, provenance, verification, and envelope semantics", () => {
    render(<ReportView report={report("full")} />);
    expect(screen.getByText("Executive Summary")).toBeTruthy();
    expect(screen.getByText("INR 100–INR 200")).toBeTruthy();
    expect(screen.getByText("derived")).toBeTruthy();
  });
  it("renders partial absence without zero", () => {
    render(<ReportView report={report("partial")} />);
    expect(screen.getByText("Partial assessment")).toBeTruthy();
    expect(screen.getByText("Not provided")).toBeTruthy();
    expect(screen.queryByText("INR 0")).toBeNull();
  });
  it("renders refusal without fabricating downstream findings", () => {
    render(<ReportView report={report("refused")} />);
    expect(screen.getByText("Evidence was insufficient")).toBeTruthy();
    expect(screen.queryByText("Expected Benefits")).toBeNull();
  });
});
describe("informational alternatives and sensitivity", () => {
  it("preserves skipped and failed backend rows without recommendation wording", () => {
    const doc = report("full");
    doc.sections.push(
      {
        key: "alternative_solutions",
        number: 6,
        title: "Alternative Solutions",
        layer: 1,
        statements: [
          {
            text: "May be preferable when data is already structured.",
            origin: "code",
            source_statement: null,
            guard_notes: [],
            verbatim_from: null,
          },
        ],
        figures: [],
        tables: [],
        gaps: [],
        notes: [],
        audit_notes: [],
        drivers: [],
        validation_items: [],
      },
      {
        key: "sensitivity_analysis",
        number: 13,
        title: "Sensitivity Analysis",
        layer: 1,
        statements: [],
        figures: [],
        tables: [
          {
            key: "sensitivity",
            label: "Sensitivity",
            columns: ["Variable", "Result"],
            rows: [
              [
                { text: "Data quality", figure_key: null },
                { text: "Skipped — not collected", figure_key: null },
              ],
              [
                { text: "Integration", figure_key: null },
                { text: "Could not be evaluated — failed", figure_key: null },
              ],
            ],
            note: "",
          },
        ],
        gaps: [],
        notes: [],
        audit_notes: [],
        drivers: [],
        validation_items: [],
      },
    );
    render(<ReportView report={doc} />);
    expect(screen.getByText("Skipped — not collected")).toBeTruthy();
    expect(screen.getByText("Could not be evaluated — failed")).toBeTruthy();
    expect(screen.getByText("May be preferable when data is already structured.")).toBeTruthy();
    expect(screen.queryByText(/recommended|winner|best option/i)).toBeNull();
  });
});
