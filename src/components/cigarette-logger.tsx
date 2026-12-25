"use client";

import { useEffect, useState } from "react";
import { Field, post } from "@/components/ui";

export type CigaretteView = {
  date: string;
  today: number;
  yesterday: number;
  average7: number;
  target: number;
  warning: boolean;
  over: boolean;
  within: boolean;
  showStreak: boolean;
  streak: { current: number; best: number };
  chart: Array<{ date: string; count: number; target: number }>;
  events: Array<{ id: string; smoked_at: string; local_date: string; source: string; note: string }>;
  lastEventId: string | null;
};

export function CigaretteLogger({
  data,
  onChange,
  detailed = false,
}: {
  data: CigaretteView;
  onChange: (next: CigaretteView) => void;
  detailed?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [undoUntil, setUndoUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [backfill, setBackfill] = useState("1");

  useEffect(() => {
    if (!undoUntil) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [undoUntil]);

  const undoLeft = Math.max(0, Math.ceil((undoUntil - now) / 1000));

  async function run(action: () => Promise<CigaretteView>) {
    setBusy(true);
    setError("");
    try {
      onChange(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update cigarettes.");
    } finally {
      setBusy(false);
    }
  }

  const maxBar = Math.max(1, data.target, ...data.chart.map((day) => day.count));

  return (
    <div className="stack">
      <div className="cig-count-row">
        <div>
          <div className="sys-kicker">Today</div>
          <div className={data.warning ? "sys-red cig-count" : "cig-count"}>{data.today}</div>
        </div>
        <div>
          <div className="sys-kicker">Target</div>
          <div className="cig-count">{data.target}</div>
        </div>
        <div>
          <div className="sys-kicker">Yesterday</div>
          <div className="cig-count">{data.yesterday}</div>
        </div>
        <div>
          <div className="sys-kicker">7-day avg</div>
          <div className="cig-count">{data.average7}</div>
        </div>
      </div>
      <p className={data.warning ? "sys-red" : "sys-muted"}>
        {data.over
          ? `Over today's target of ${data.target}.`
          : data.warning
            ? `At today's target of ${data.target}. The next cigarette goes over.`
            : `${Math.max(0, data.target - data.today)} left before today's target.`}
      </p>
      {data.showStreak ? (
        <p className="sys-muted">Smoke-free streak {data.streak.current} · best {data.streak.best}. Secondary to the daily count.</p>
      ) : null}
      <div className="row">
        <button
          className="sys-btn danger cig-tap"
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await post<{ view: CigaretteView }>("/api/smoking/tap");
              setUndoUntil(Date.now() + 10_000);
              setNow(Date.now());
              return result.view;
            })
          }
        >
          +1 cigarette
        </button>
        {undoLeft > 0 ? (
          <button
            className="sys-btn"
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const view = await post<CigaretteView>("/api/smoking/undo");
                setUndoUntil(0);
                return view;
              })
            }
          >
            Undo {undoLeft}s
          </button>
        ) : null}
      </div>
      {error ? <p className="sys-red">{error}</p> : null}
      {detailed ? (
        <>
          <div className="cig-chart" aria-label="Cigarettes over the last 21 days">
            {data.chart.map((day) => (
              <div key={day.date} className="cig-bar" title={`${day.date}: ${day.count}`}>
                <span
                  className={day.count > day.target ? "over" : day.count >= day.target && day.target > 0 ? "warn" : ""}
                  style={{ height: `${Math.max(6, (day.count / maxBar) * 100)}%` }}
                />
              </div>
            ))}
          </div>
          <p className="sys-muted">Last {data.chart.length} days. Bar height is the cigarette count.</p>
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => post<CigaretteView>("/api/smoking/backfill", { count: Number(backfill) }));
            }}
          >
            <Field label="Forgot to log earlier today">
              <input className="sys-input" type="number" min={1} max={30} value={backfill} onChange={(event) => setBackfill(event.target.value)} />
            </Field>
            <button className="sys-btn" type="submit" disabled={busy}>Add missed cigarettes</button>
          </form>
          <div className="stack">
            <div className="sys-kicker">Recent taps</div>
            {data.events.length === 0 ? <p className="sys-muted">No cigarettes logged in the last few days.</p> : null}
            {data.events.map((event) => (
              <div key={event.id} className="row" style={{ justifyContent: "space-between" }}>
                <span>
                  {event.local_date} · {new Date(event.smoked_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
                  {event.source === "migrated" ? " · migrated" : ""}
                  {event.source === "backfill" ? " · backfill" : ""}
                </span>
                <button
                  className="sys-btn"
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => post<CigaretteView>("/api/smoking/delete", { id: event.id }))}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
