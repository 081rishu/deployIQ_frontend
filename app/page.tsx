"use client";
import { useState } from "react";
import { startInterview } from "@/lib/api/interview";
import { runAssessment } from "@/lib/api/assessment";
import { Interview } from "@/components/interview/Interview";
import { ReportView } from "@/components/report/ReportView";
import type { AssessmentState, InterviewResponse, ReportJson, Sector } from "@/lib/api/contracts";

type Screen = "setup" | "interview" | "completion" | "policy" | "analysis" | "report";
export default function Home() {
  const [screen, setScreen] = useState<Screen>("setup"),
    [sector, setSector] = useState<Sector>("customer_support"),
    [problem, setProblem] = useState(""),
    [interview, setInterview] = useState<InterviewResponse | null>(null),
    [terminal, setTerminal] = useState<AssessmentState | null>(null),
    [policy, setPolicy] = useState<"cost_eliminated" | "capacity_retained" | null>(null),
    [report, setReport] = useState<ReportJson | null>(null),
    [markdown, setMarkdown] = useState<string>(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const begin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const r = await startInterview(sector, problem);
      setInterview(r);
      setScreen("interview");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start the assessment.");
    } finally {
      setLoading(false);
    }
  };
  const analyze = async () => {
    if (!terminal || !policy) return;
    setScreen("analysis");
    try {
      const r = await runAssessment(terminal, policy);
      if (!r.report_json) throw new Error("The assessment service did not provide a report.");
      setReport(r.report_json);
      setMarkdown(r.report_markdown ?? "");
      setScreen("report");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create the assessment report.");
      setScreen("policy");
    }
  };
  if (screen === "report" && report) return <ReportView report={report} markdown={markdown} />;
  if (screen === "interview" && interview)
    return (
      <Interview
        sector={sector}
        initial={interview}
        onComplete={(s) => {
          setTerminal(s);
          setScreen("completion");
        }}
      />
    );
  if (screen === "analysis")
    return (
      <main className="flex min-h-screen items-center justify-center px-5">
        <div className="max-w-md text-center">
          <div className="pulse mx-auto h-12 w-12 rounded-full bg-[var(--brand-soft)]" />
          <h1 className="mt-6 text-3xl font-semibold">Preparing your assessment</h1>
          <p className="mt-3 leading-7 text-[var(--muted)]">
            We’re preparing the decision report from the assessment you shared. This may take a
            moment.
          </p>
        </div>
      </main>
    );
  if (screen === "completion")
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center px-5">
        <div className="w-full rounded-2xl bg-white p-8 shadow-sm ring-1 ring-[var(--line)]">
          <p className="text-sm font-medium text-[var(--brand)]">DeployIQ assessment</p>
          <h1 className="mt-2 text-3xl font-semibold">Interview complete</h1>
          <p className="mt-4 leading-7 text-[var(--muted)]">
            {interview?.completion_statement || "Your interview is ready for analysis."}
          </p>
          <button
            onClick={() => setScreen("policy")}
            className="mt-7 rounded-lg bg-[var(--brand)] px-5 py-3 text-white"
          >
            Continue to analysis
          </button>
        </div>
      </main>
    );
  if (screen === "policy")
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center px-5">
        <div className="w-full rounded-2xl bg-white p-8 shadow-sm ring-1 ring-[var(--line)]">
          <p className="text-sm font-medium text-[var(--brand)]">One analysis choice</p>
          <h1 className="mt-2 text-3xl font-semibold">How should freed labor time be treated?</h1>
          <p className="mt-3 text-[var(--muted)]">
            This policy is required for the backend’s economic analysis. DeployIQ does not select it
            for you.
          </p>
          {error && (
            <p role="alert" className="mt-4 text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="mt-6 grid gap-3">
            <button
              onClick={() => setPolicy("cost_eliminated")}
              className={`rounded-xl border p-5 text-left ${policy === "cost_eliminated" ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--line)]"}`}
            >
              <b>Cost eliminated</b>
              <span className="mt-1 block text-sm text-[var(--muted)]">
                Treat reduced labor demand as eliminated cost.
              </span>
            </button>
            <button
              onClick={() => setPolicy("capacity_retained")}
              className={`rounded-xl border p-5 text-left ${policy === "capacity_retained" ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--line)]"}`}
            >
              <b>Capacity retained</b>
              <span className="mt-1 block text-sm text-[var(--muted)]">
                Treat freed time as retained capacity rather than cost reduction.
              </span>
            </button>
          </div>
          <button
            disabled={!policy}
            onClick={analyze}
            className="mt-6 rounded-lg bg-[var(--brand)] px-5 py-3 text-white disabled:opacity-50"
          >
            Generate assessment
          </button>
        </div>
      </main>
    );
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl items-center px-5 py-12">
      <section className="grid w-full gap-14 lg:grid-cols-[1.1fr_.9fr]">
        <div>
          <p className="text-lg font-bold tracking-tight">DeployIQ</p>
          <p className="mt-16 text-sm font-medium uppercase tracking-[.16em] text-[var(--brand)]">
            AI opportunity assessment
          </p>
          <h1 className="mt-4 max-w-xl text-5xl font-semibold leading-[1.04] tracking-tight md:text-6xl">
            Understand where AI could create real operational value.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-[var(--muted)]">
            A careful conversation about your workflow, followed by a structured decision-support
            assessment.
          </p>
        </div>
        <form
          onSubmit={begin}
          className="rounded-2xl bg-white p-7 shadow-sm ring-1 ring-[var(--line)]"
        >
          <h2 className="text-xl font-semibold">Start an assessment</h2>
          <label className="mt-6 block text-sm font-medium" htmlFor="sector">
            What area are you assessing?
          </label>
          <select
            id="sector"
            value={sector}
            onChange={(e) => setSector(e.target.value as Sector)}
            className="mt-2 w-full rounded-lg border border-[var(--line)] bg-white p-3"
          >
            <option value="customer_support">Customer Support</option>
            <option value="document_processing">Document Processing</option>
          </select>
          <label className="mt-5 block text-sm font-medium" htmlFor="problem">
            What would you like to understand?{" "}
            <span className="font-normal text-[var(--muted)]">Optional</span>
          </label>
          <textarea
            id="problem"
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
            rows={4}
            className="mt-2 w-full resize-none rounded-lg border border-[var(--line)] p-3"
            placeholder="For example, a workflow your team would like to improve."
          />
          {error && (
            <p role="alert" className="mt-4 text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
          <button
            disabled={loading}
            className="mt-6 w-full rounded-lg bg-[var(--brand)] px-5 py-3 font-medium text-white transition hover:bg-[var(--brand-deep)] disabled:cursor-wait disabled:opacity-60"
          >
            {loading ? "Preparing interview…" : "Start assessment"}
          </button>
          <p className="mt-4 text-center text-xs leading-5 text-[var(--muted)]">
            You’ll begin with a voice conversation. Text input is always available.
          </p>
        </form>
      </section>
    </main>
  );
}
