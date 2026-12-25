"use client";

import { useState } from "react";
import { Panel, post, useApi } from "@/components/ui";

type Report = {
  overall?: string;
  sections?: Array<{ title: string; finding: string }>;
  distinctions?: { failures: string[]; disruptions: string[]; partial: string[]; progress: string[] };
  priorities?: string[];
};

type Review = {
  week_start: string;
  model?: string;
  report: Report;
  smoking?: { total: number; previousTotal: number; change: number; daysUnderTarget: number; daysCounted: number };
};
type History = { reports: Array<{ week_start: string; model: string; report: Report; created_at: string }> };
type Progression = {
  suggestions: Array<{
    id: string;
    area: string;
    subject: string;
    action: string;
    current_value: string;
    proposed_value: string;
    reason: string;
    status: string;
  }>;
  history: Array<{ area: string; subject: string; previous_value: string; new_value: string; accepted: boolean; created_at: string }>;
};

export default function ReviewPage() {
  const { data, reload } = useApi<Review>("/api/review");
  const history = useApi<History>("/api/review/history");
  const progression = useApi<Progression>("/api/progression");
  const [message, setMessage] = useState("");
  const report = data?.report;

  return (
    <div className="stack">
      <Panel title="Weekly Report">
        <p className="sys-muted">Week of {String(data?.week_start ?? "").slice(0, 10)}. {data?.model ? `Model: ${data.model}` : ""}</p>
        <p>{report?.overall}</p>
        {data?.smoking ? (
          <p>
            Cigarettes this week: {data.smoking.total}. Previous week: {data.smoking.previousTotal}. Change: {data.smoking.change > 0 ? "+" : ""}{data.smoking.change}. Days at or under target: {data.smoking.daysUnderTarget}/{data.smoking.daysCounted}.
          </p>
        ) : null}
        {(report?.sections ?? []).map((section) => (
          <p key={section.title}><strong>{section.title}.</strong> {section.finding}</p>
        ))}
        {report?.distinctions ? (
          <>
            <p>Failures: {report.distinctions.failures.join("; ") || "none logged"}</p>
            <p>Disruptions: {report.distinctions.disruptions.join("; ") || "none logged"}</p>
            <p>Partial: {report.distinctions.partial.join("; ") || "none logged"}</p>
            <p>Progress: {report.distinctions.progress.join("; ") || "none logged"}</p>
          </>
        ) : null}
        <h3 className="sys-kicker">Next week</h3>
        {(report?.priorities ?? []).map((item) => <p key={item}>{item}</p>)}
        <div className="row">
          <button className="sys-btn" type="button" onClick={() => void post("/api/review/generate").then(() => { void reload(); void history.reload(); void progression.reload(); })}>Regenerate</button>
          <button className="sys-btn primary" type="button" onClick={() => void post<{ awarded: boolean; amountPaise: number }>("/api/review/complete").then((result) => {
            setMessage(result.awarded ? `Review closed. Earned ₹${result.amountPaise / 100}.` : "Review already rewarded or cap reached.");
          })}>Mark reviewed</button>
        </div>
        {message ? <p className="sys-ok">{message}</p> : null}
      </Panel>
      <Panel title="Level up">
        <p className="sys-muted">Suggestions need your acceptance. Sadhana is never raised by the system.</p>
        {(progression.data?.suggestions ?? []).map((item) => (
          <div key={item.id} className="stack" style={{ marginBottom: 12 }}>
            <p><strong>{item.subject}</strong> · {item.area} · {item.action}</p>
            <p>{item.current_value} → {item.proposed_value}</p>
            <p className="sys-muted">{item.reason}</p>
            {item.status === "pending" ? (
              <div className="row">
                <button className="sys-btn primary" type="button" onClick={() => void post("/api/progression/decide", { id: item.id, accept: true }).then(() => progression.reload())}>Accept</button>
                <button className="sys-btn" type="button" onClick={() => void post("/api/progression/decide", { id: item.id, accept: false }).then(() => progression.reload())}>Not yet</button>
              </div>
            ) : (
              <p className="sys-muted">{item.status}</p>
            )}
          </div>
        ))}
        {(progression.data?.suggestions ?? []).length === 0 ? <p>No progression suggestions for this week yet.</p> : null}
      </Panel>
      <Panel title="Target history">
        {(progression.data?.history ?? []).map((item, index) => (
          <p key={`${item.created_at}-${index}`}>{item.subject}: {item.previous_value} → {item.new_value} · {item.accepted ? "accepted" : "not yet"}</p>
        ))}
      </Panel>
      <Panel title="Report history">
        {(history.data?.reports ?? []).map((item) => (
          <p key={String(item.week_start)}>{String(item.week_start).slice(0, 10)} · {item.report?.overall ?? "Saved report"}</p>
        ))}
      </Panel>
    </div>
  );
}
