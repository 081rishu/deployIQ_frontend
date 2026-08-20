import { api } from "./client";
import type { InterviewResponse, AssessmentState, ConversationContext, Sector } from "./contracts";
export const startInterview = (sector: Sector, problem: string) =>
  api<InterviewResponse>("/api/interview/start", { sector, problem, warm_up: true });
export const sendTextTurn = (
  state: AssessmentState,
  message: string,
  context: ConversationContext | null,
) => api<InterviewResponse>("/api/interview/turn", { state, message, context });
