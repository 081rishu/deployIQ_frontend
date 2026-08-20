"use client";
import { useEffect } from "react";
import type { Figure, ReportJson, ReportSection } from "@/lib/api/contracts";

function value(f: Figure) {
  if (f.status !== "known") return null;
  if (f.range_semantics === "category") return f.value_text;
  const a = f.value_min,
    b = f.value_max;
  if (a === null || b === null) return "Unavailable";
  const n = (x: number) =>
    f.unit === "money" ? x.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(x);
  const prefix = f.unit === "money" && f.currency ? `${f.currency} ` : "";
  const suffix =
    (
      { percent: "%", months: " months", hours: " hours", minutes: " minutes" } as Record<
        string,
        string
      >
    )[f.unit] ?? "";
  return `${prefix}${n(a)}${a === b ? "" : "–" + (prefix + n(b))}${suffix}`;
}
function FigureCard({ figure }: { figure: Figure }) {
  const unknown = figure.status !== "known";
  return (
    <details className="rounded-xl border border-[var(--line)] bg-white p-4">
      <summary className="list-none cursor-pointer">
        <div className="text-sm text-[var(--muted)]">{figure.label}</div>
        <div
          className={
            unknown
              ? "mt-1 text-base font-semibold text-[var(--muted)]"
              : "mt-1 text-xl font-semibold"
          }
        >
          {unknown
            ? figure.status === "absent"
              ? "Not provided"
              : "Not computable"
            : value(figure)}
        </div>
        {unknown ? (
          <p className="mb-0 mt-2 text-sm text-[var(--muted)]">{figure.absence_reason}</p>
        ) : (
          <span className="mt-2 inline-block rounded-full bg-[var(--brand-soft)] px-2 py-1 text-xs font-medium text-[var(--brand)]">
            {figure.provenance ?? "Provenance unavailable"}
          </span>
        )}
      </summary>
      {!unknown && (
        <div className="mt-4 border-t pt-3 text-sm leading-6 text-[var(--muted)]">
          <p>
            <b>Range:</b>{" "}
            {figure.range_semantics === "envelope" ? "Calculated envelope" : figure.range_semantics}
          </p>
          <p>
            <b>Derivation:</b> {figure.derivation}
          </p>
          <p>
            <b>Verification:</b>{" "}
            {figure.citations.length
              ? figure.citations.map((c) => c.verification ?? "not recorded").join(", ")
              : "Not recorded"}
          </p>
          {figure.citations.map((c) => (
            <p key={c.evidence_id}>
              <b>Source:</b> {c.source}
              {c.source_url && (
                <>
                  {" "}
                  ·{" "}
                  <a className="text-[var(--brand)] underline" href={c.source_url} target="_blank">
                    Open source
                  </a>
                </>
              )}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
function Section({ section }: { section: ReportSection }) {
  return (
    <section id={section.key} className="border-b border-[var(--line)] py-9 last:border-0">
      <p className="text-xs font-bold uppercase tracking-[.16em] text-[var(--brand)]">
        {section.number > 0 ? `Section ${section.number}` : "Assessment analysis"}
      </p>
      <h2 className="mt-2 text-2xl font-semibold">{section.title}</h2>
      <div className="mt-5 space-y-3 leading-7 text-[#33413c]">
        {section.statements.map((s, i) => (
          <p key={i}>{s.text}</p>
        ))}
      </div>
      {section.drivers.length > 0 && (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {section.drivers.map((d) => (
            <div className="rounded-lg bg-[var(--surface)] p-3" key={d.key}>
              <p className="text-xs uppercase text-[var(--muted)]">
                {d.presentation_class.replaceAll("_", " ")}
              </p>
              <p className="font-medium">{d.label}</p>
              <p className="mt-1 text-sm text-[var(--muted)]">{d.statement.text}</p>
            </div>
          ))}
        </div>
      )}
      {section.figures.length > 0 && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {section.figures.map((f) => (
            <FigureCard key={f.key} figure={f} />
          ))}
        </div>
      )}
      {section.tables.map((t) => (
        <div className="mt-6 overflow-x-auto" key={t.key}>
          <h3 className="font-medium">{t.label}</h3>
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr>
                {t.columns.map((c) => (
                  <th className="border-b p-2 text-[var(--muted)]" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td className="border-b p-2" key={j}>
                      {c.text ?? c.figure_key}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {t.note && <p className="mt-2 text-sm text-[var(--muted)]">{t.note}</p>}
        </div>
      ))}
      {section.gaps.length > 0 && (
        <div className="mt-5 rounded-lg border border-[#e8caca] bg-[#fff8f8] p-4">
          <h3 className="font-medium">Gaps and limitations</h3>
          {section.gaps.map((g, i) => (
            // Gap labels are not unique within a section — the registry can
            // report the same limitation for several candidates.
            <p className="mt-2 text-sm" key={`${g.kind}-${g.label}-${i}`}>
              <b>{g.label}.</b> {g.detail} {g.consequence}
            </p>
          ))}
        </div>
      )}
      {section.validation_items.map((v) => (
        <div className="mt-4 rounded-lg bg-[var(--brand-soft)] p-4" key={v.key}>
          <h3 className="font-medium">{v.title}</h3>
          <p className="mt-1 text-sm">{v.what_is_missing}</p>
          <p className="mt-1 text-sm text-[var(--muted)]">Collect: {v.what_to_collect}</p>
        </div>
      ))}
    </section>
  );
}
export function ReportView({ report, markdown = "" }: { report: ReportJson; markdown?: string }) {
  const refused = report.mode === "refused";

  // Every figure's derivation, provenance and citations live inside a
  // collapsed <details>. A print with those closed would drop exactly the
  // evidence the report exists to carry, so they are opened for the print and
  // restored afterwards. Bound to the events rather than the button so
  // Ctrl+P produces the same document.
  useEffect(() => {
    const opened: HTMLDetailsElement[] = [];
    const expand = () => {
      document.querySelectorAll("details").forEach((d) => {
        if (!d.open) {
          d.open = true;
          opened.push(d);
        }
      });
    };
    const restore = () => {
      opened.forEach((d) => (d.open = false));
      opened.length = 0;
    };
    window.addEventListener("beforeprint", expand);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", expand);
      window.removeEventListener("afterprint", restore);
    };
  }, []);

  const downloadMarkdown = () => {
    const stamp = (report.manifest?.generated_at || "").slice(0, 10) || "report";
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `deployiq-assessment-${stamp}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <main className="mx-auto max-w-6xl px-5 py-8">
      <header className="flex items-center justify-between border-b border-[var(--line)] pb-6">
        <span className="text-lg font-bold tracking-tight">DeployIQ</span>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1 text-sm capitalize text-[var(--brand)]">
            {report.mode} assessment
          </span>
          <button
            onClick={() => window.print()}
            className="no-print rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white"
          >
            Download PDF
          </button>
          {markdown && (
            <button
              onClick={downloadMarkdown}
              className="no-print rounded-lg border border-[var(--line)] px-4 py-2 text-sm"
            >
              Markdown
            </button>
          )}
        </div>
      </header>
      {refused ? (
        <div className="mt-8 rounded-xl border border-[#e8caca] bg-[#fff8f8] p-6">
          <h1 className="text-3xl font-semibold">
            Assessment could not establish a proposed solution
          </h1>
          <p className="mt-3 max-w-2xl text-[#6d3636]">{report.refusal_reason}</p>
        </div>
      ) : report.mode === "partial" ? (
        <div className="mt-8 rounded-xl border border-[#e6d7ad] bg-[#fffcf2] p-5">
          <b>Partial assessment</b>
          <p className="mt-1 text-sm">
            Some analysis could not be established. Unavailable values are shown with their
            backend-provided reasons.
          </p>
        </div>
      ) : null}
      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_1fr]">
        <nav className="hidden lg:block">
          <p className="text-sm font-medium">Report sections</p>
          <ol className="mt-3 space-y-2 text-sm text-[var(--muted)]">
            {report.sections.map((s) => (
              <li key={s.key}>
                <a href={`#${s.key}`}>
                  {s.number ? `${s.number}. ` : ""}
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article className="min-w-0 rounded-2xl bg-white px-5 shadow-sm ring-1 ring-[var(--line)] md:px-8">
          {report.sections.map((s) => (
            <Section key={s.key} section={s} />
          ))}
        </article>
      </div>
    </main>
  );
}
