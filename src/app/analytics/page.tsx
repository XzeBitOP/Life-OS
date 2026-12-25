"use client";

import { Panel, useApi } from "@/components/ui";

type Analytics = {
  month: string;
  sadhanaNote: string;
  metrics: Array<{ label: string; current: number; previous: number; target: number; note: string }>;
  cravings?: {
    total: number;
    resisted: number;
    resistedRate: number;
    triggers: Record<string, number>;
    timesOfDay: Record<string, number>;
  };
};

export default function AnalyticsPage() {
  const { data, error, loading } = useApi<Analytics>("/api/analytics");
  if (loading) return <p>Loading analytics…</p>;
  if (error || !data) return <p className="sys-red">{error}</p>;
  return (
    <div className="stack">
      <Panel title="Analytics">
        <p className="sys-muted">Month {data.month}. {data.sadhanaNote}</p>
        {data.metrics.map((metric) => (
          <div key={metric.label} style={{ marginBottom: 12 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{metric.label}</strong>
              <span>{metric.current} now · {metric.previous} last month · target {metric.target}</span>
            </div>
            <div className="bar"><span style={{ width: `${Math.min(100, metric.target ? (metric.current / metric.target) * 100 : 0)}%` }} /></div>
            <p className="sys-muted">{metric.note}</p>
          </div>
        ))}
      </Panel>
      <Panel title="Cravings">
        <p>{data.cravings?.total ?? 0} logged · resisted {data.cravings?.resisted ?? 0} · rate {data.cravings?.resistedRate ?? 0}%</p>
        <h3 className="sys-kicker">Triggers</h3>
        {Object.entries(data.cravings?.triggers ?? {}).map(([key, value]) => <p key={key}>{key}: {value}</p>)}
        <h3 className="sys-kicker">Times of day</h3>
        {Object.entries(data.cravings?.timesOfDay ?? {}).map(([key, value]) => <p key={key}>{key}: {value}</p>)}
      </Panel>
    </div>
  );
}
