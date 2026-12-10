"use client";

import { useState } from "react";
import { ApiError, generateReport, IncidentReportResult } from "@/services/api";
import { Empty, Section } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";
import { MarkdownView } from "@/components/reports/MarkdownView";

type Props = {
  venueName?: string;
};

export function ReportPanel({ venueName }: Props) {
  const [report, setReport] = useState<IncidentReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await generateReport({
        use_live_twin: true,
        venue_name: venueName,
        event_name: venueName ? `${venueName} — After-Action Report` : undefined,
      });
      setReport(data);
    } catch (e) {
      setReport(null);
      setError(e instanceof ApiError ? e.message : "Report service unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const onDownload = () => {
    if (!report?.markdown) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const blob = new Blob([report.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `crowdpulse-incident-report-${stamp}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const md = report?.markdown || "";
  const ctx = report?.context;

  return (
    <Section
      title="After-action report"
      hint="Built from the live venue, alert timeline and your decisions"
      className="mx-auto max-w-4xl"
      action={
        <div className="flex gap-2">
          <button type="button" onClick={onDownload} disabled={!md} className="btn-outline">
            <Icon name="download" size={15} /> Download
          </button>
          <button type="button" onClick={onGenerate} disabled={loading} className="btn-primary">
            {loading ? "Generating…" : "Generate report"}
          </button>
        </div>
      }
    >
      {error && <p className="notice notice-error mb-4" role="alert">{error}</p>}

      {report && (
        <div className="mb-5 flex flex-wrap gap-2">
          <span className="chip">Source: {report.source || "template"}</span>
          {typeof ctx?.peak_dcrs === "number" && (
            <span className="chip">
              Peak score {ctx.peak_dcrs.toFixed(1)}
              {ctx.peak_zone ? ` in zone ${ctx.peak_zone}` : ""}
            </span>
          )}
          {report.persisted && <span className="chip !text-signal-green">Saved</span>}
        </div>
      )}

      {md ? (
        <MarkdownView source={md} />
      ) : (
        <Empty title="No report yet">
          A report covers peak risk, the alert timeline, accepted and dismissed actions, and suggested improvements.
        </Empty>
      )}
    </Section>
  );
}
