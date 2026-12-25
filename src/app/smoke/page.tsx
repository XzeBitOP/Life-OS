"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, inr, post, useApi } from "@/components/ui";

type Smoke = {
  quitDate: string;
  weddingDate: string;
  baseline: number;
  streak: { current: number; best: number };
  moneySavedPaise: number;
  cigarettesAvoided: number;
  logs: Array<{ local_date: string; cigarettes: number; notes: string }>;
  cravings: Array<{ trigger: string; intensity: number; outcome: string }>;
  plan: { stage: number; product: string; clinician_notes: string; dependence_notes: string };
};

export default function SmokePage() {
  const { data, reload } = useApi<Smoke>("/api/smoking");
  const [message, setMessage] = useState("");

  async function log(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/smoking/log", {
      cigarettes: Number(form.get("cigarettes")),
      notes: form.get("notes"),
      nrtUsed: form.get("nrt") === "on",
    });
    setMessage("Logged honestly. A lapse resets the continuous streak and keeps earlier progress.");
    await reload();
  }

  async function plan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/smoking/nrt", {
      stage: Number(form.get("stage")),
      product: form.get("product"),
      clinicianNotes: form.get("clinician"),
      dependenceNotes: form.get("dependence"),
    });
    await reload();
  }

  if (!data) return <p>Loading…</p>;
  return (
    <div className="stack">
      <Panel title="Smoking freedom">
        <p>Quit date {data.quitDate}. Wedding {data.weddingDate}. Baseline {data.baseline}/day.</p>
        <p>Current streak {data.streak.current} · Best {data.streak.best}</p>
        <p>Estimated cigarettes avoided {data.cigarettesAvoided}. Estimated money not spent {inr(data.moneySavedPaise)}. This is not added to the spending ledger.</p>
        <p className="sys-muted">Nicotine replacement is clinician-guided. The system does not prescribe a dose. Amla goli is an oral substitute, not withdrawal treatment.</p>
      </Panel>
      <Panel title="Today">
        <form className="stack" onSubmit={log}>
          <Field label="Cigarettes today"><input className="sys-input" name="cigarettes" type="number" min={0} defaultValue={0} /></Field>
          <label className="row"><input type="checkbox" name="nrt" /> Used planned replacement</label>
          <Field label="Notes"><textarea className="sys-textarea" name="notes" /></Field>
          <button className="sys-btn primary" type="submit">Save log</button>
        </form>
        {message ? <p>{message}</p> : null}
      </Panel>
      <Panel title="Replacement plan">
        <form className="stack" onSubmit={plan}>
          <Field label="Stage 1-4"><input className="sys-input" name="stage" type="number" min={1} max={4} defaultValue={data.plan?.stage ?? 1} /></Field>
          <Field label="Product"><input className="sys-input" name="product" defaultValue={data.plan?.product ?? ""} /></Field>
          <Field label="Clinician notes"><textarea className="sys-textarea" name="clinician" defaultValue={data.plan?.clinician_notes ?? ""} /></Field>
          <Field label="Dependence notes"><textarea className="sys-textarea" name="dependence" defaultValue={data.plan?.dependence_notes ?? ""} /></Field>
          <button className="sys-btn" type="submit">Save plan</button>
        </form>
      </Panel>
      <Panel title="Timeline">
        {data.logs.map((row) => <p key={String(row.local_date)}>{String(row.local_date).slice(0, 10)} · {row.cigarettes} cigarettes</p>)}
      </Panel>
      <Panel title="Cravings">
        {data.cravings.map((row, index) => <p key={index}>{row.trigger} · {row.intensity}/10 · {row.outcome}</p>)}
      </Panel>
    </div>
  );
}
