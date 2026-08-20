export type Sector = "customer_support" | "document_processing";
export type InterviewStatus = "interviewing" | "clarifying" | "ready" | "uncertain";
export type NeedType =
  | "missing"
  | "ambiguous"
  | "low_confidence"
  | "contradiction"
  | "drill_deeper";
export type Phase = "warmup" | "discovery" | "clarification" | "done";
export type Provenance = "user_provided" | "sourced" | "estimated" | "assumed" | "derived";

export interface RangeEstimate {
  min: number;
  max: number;
  confidence: "low" | "medium" | "high";
  provenance: Provenance;
  source: string;
  source_id: string | null;
}
export interface AssessmentState {
  sector: Sector;
  problem: string;
  geography: string | null;
  process: string | null;
  monthly_volume: RangeEstimate | null;
  avg_time_per_unit_minutes: RangeEstimate | null;
  current_headcount: RangeEstimate | null;
  worker_role: string | null;
  worker_role_canonical: string | null;
  fully_loaded_annual_cost: RangeEstimate | null;
  fraction_time_on_process: RangeEstimate | null;
  annual_tooling_cost: RangeEstimate | null;
  monthly_tooling_cost: RangeEstimate | null;
  error_rate: RangeEstimate | null;
  rework_time_per_error_minutes: RangeEstimate | null;
  annual_rework_cost: RangeEstimate | null;
  annual_other_direct_cost: RangeEstimate | null;
  other_direct_cost_description: string | null;
  current_quality_metric: string | null;
  current_quality_value: RangeEstimate | null;
  required_accuracy: RangeEstimate | null;
  existing_data: string | null;
  data_readiness: string | null;
  current_tools: string[];
  integration_complexity: string | null;
  risk: Record<string, unknown>;
  process_stages: unknown[];
  provenance: Record<string, Provenance>;
  turn_count: number;
  complete: boolean;
  status: InterviewStatus;
  field_resolution: Record<string, { status: string; attempts: number; reason: string | null }>;
}
export interface ConversationContext {
  name: string | null;
  phase: Phase;
  warmup_turns: number;
  warmup_completed: boolean;
  recent_turns: string[];
}
export interface InterviewResponse {
  state: AssessmentState;
  context: ConversationContext | null;
  phase: Phase | null;
  uncollected_tier2: string[];
  completion_statement: string;
  updated_fields: string[];
  acknowledgment: string | null;
  question: string | null;
  stop: boolean;
  status: InterviewStatus;
  need_type: NeedType | null;
  stop_reason: string | null;
}
export interface VoiceResponse extends InterviewResponse {
  type: "ready" | "turn";
  transcript?: string;
  audio?: string;
  // The container the provider produced — "wav" from Groq's Orpheus, "mp3"
  // from OpenAI. Sent so the client does not have to guess the MIME type.
  audio_format?: string;
  // True when no speech provider was available; the client speaks locally.
  speech_unavailable?: boolean;
}
export type FigureStatus = "known" | "absent" | "not_computable";
export type RangeSemantics = "envelope" | "scenario" | "point" | "category";
export interface Citation {
  evidence_id: string;
  source: string;
  source_url: string | null;
  as_of: string;
  geography: string;
  verification: "primary_document" | "search_snippet" | "unverified" | null;
  provenance: Provenance | null;
  registry: string;
  note: string;
}
export interface Figure {
  key: string;
  label: string;
  status: FigureStatus;
  value_min: number | null;
  value_max: number | null;
  value_text: string | null;
  unit: string;
  unit_detail: string;
  currency: string | null;
  provenance: Provenance | null;
  provenance_mix: Provenance[];
  confidence: string | null;
  range_semantics: RangeSemantics;
  source_ids: string[];
  citations: Citation[];
  unresolved_source_ids: string[];
  derivation: string;
  absence_reason: string;
  flags: string[];
  origin_module: string;
}
export interface Statement {
  text: string;
  origin: "code" | "llm";
  source_statement: string | null;
  guard_notes: string[];
  verbatim_from: string | null;
}
export interface Table {
  key: string;
  label: string;
  columns: string[];
  rows: Array<Array<{ text: string | null; figure_key: string | null }>>;
  note: string;
}
export interface Driver {
  key: string;
  label: string;
  statement: Statement;
  driver_type: string;
  presentation_class: "economically_active" | "factual_input" | "data_coverage";
  rank: number;
  impact: number;
  dominant_quantity: string;
  confidence: string;
  provenance: Provenance | null;
  uncertainty_type: string;
  relative_width: number | null;
  uncertainty_index: number | null;
  evidence_notes: string[];
}
export interface ValidationItem {
  key: string;
  title: string;
  what_is_missing: string;
  why_it_matters: string;
  what_to_collect: string;
  gap_kind: string;
  priority_basis: string;
  impact: number | null;
}
export interface ReportSection {
  key: string;
  number: number;
  title: string;
  layer: 1 | 2 | 3;
  statements: Statement[];
  figures: Figure[];
  tables: Table[];
  gaps: Array<{ kind: string; label: string; detail: string; consequence: string }>;
  notes: string[];
  audit_notes: string[];
  drivers: Driver[];
  validation_items: ValidationItem[];
}
export interface ReportJson {
  mode: "full" | "partial" | "refused";
  refusal_reason: string;
  sections: ReportSection[];
  manifest: {
    generated_at: string;
    sector: Sector;
    currency: string | null;
    labor_realization: string | null;
    labor_realization_source: string;
    llm_used_for: string[];
    figure_ledger: Figure[];
    [key: string]: unknown;
  };
  validation?: {
    valid: boolean;
    checked_rules: string[];
    warnings: Array<{ code: string; message: string; section: string; severity: string }>;
  };
}
export interface AssessmentResponse {
  mode: ReportJson["mode"];
  used_narration: boolean;
  narration_issues: string[];
  labor_realization: string | null;
  labor_realization_source: "user" | "unset";
  economic_error: string[];
  report_json: ReportJson | null;
  report_markdown: string | null;
}
