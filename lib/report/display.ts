import type { Figure } from "@/lib/api/contracts";
export function figureStatusText(figure: Figure) {
  return figure.status === "absent"
    ? "Not provided"
    : figure.status === "not_computable"
      ? "Not computable"
      : "Known";
}
export function rangeLabel(figure: Figure) {
  return figure.range_semantics === "envelope" ? "Calculated envelope" : figure.range_semantics;
}
