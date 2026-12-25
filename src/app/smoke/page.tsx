"use client";

import { FormEvent, useState } from "react";
import { CigaretteLogger, type CigaretteView } from "@/components/cigarette-logger";
import { Field, Panel, inr, post, useApi } from "@/components/ui";

type Smoke = CigaretteView & {
  quitDate: string;
  weddingDate: string;
  baseline: number;
  moneySavedPaise: number;
  cigarettesAvoided: number;
  cravings: Array<{ trigger: string; intensity: number; outcome: string }>;
  plan: { stage: number; product: string; clinician_notes: string; dependence_notes: string };
};

export default function SmokePage() {
  const { data, reload, setData } = useApi<Smoke>("/api/smoking");
  const [message, setMessage] = useState("");

  async function plan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/smoking/nrt", {
      stage: Number(form.get("stage")),
      product: form.get("product"),
      clinicianNotes: form.get("clinician"),
      dependenceNotes: form.get("dependence"),
    });
    setMessage("Replacement plan saved.");
    await reload();
  }

  if (!data) return <p>Loading…</p>;
  return (
    <div className="stack">
      <Panel title="Cigarettes">
        <CigaretteLogger data={data} onChange={(next) => setData({ ...data, ...next })} detailed />
      </Panel>
      <Panel title="Smoking freedom">
        <p>Quit date {data.quitDate}. Wedding {data.weddingDate}. Baseline {data.baseline}/day.</p>
        <p>Estimated cigarettes avoided {data.cigarettesAvoided}. Estimated money not spent {inr(data.moneySavedPaise)}. This is not added to the spending ledger.</p>
        <p className="sys-muted">Nicotine replacement is clinician-guided. The system does not prescribe a dose. Amla goli is an oral substitute, not withdrawal treatment.</p>
      </Panel>
      <Panel title="Replacement plan">
        <form className="stack" onSubmit={plan}>
          <Field label="Stage 1-4"><input className="sys-input" name="stage" type="number" min={1} max={4} defaultValue={data.plan?.stage ?? 1} /></Field>
          <Field label="Product"><input className="sys-input" name="product" defaultValue={data.plan?.product ?? ""} /></Field>
          <Field label="Clinician notes"><textarea className="sys-textarea" name="clinician" defaultValue={data.plan?.clinician_notes ?? ""} /></Field>
          <Field label="Dependence notes"><textarea className="sys-textarea" name="dependence" defaultValue={data.plan?.dependence_notes ?? ""} /></Field>
          <button className="sys-btn" type="submit">Save plan</button>
        </form>
        {message ? <p>{message}</p> : null}
      </Panel>
      <Panel title="Cravings">
        {data.cravings.map((row, index) => <p key={index}>{row.trigger} · {row.intensity}/10 · {row.outcome}</p>)}
      </Panel>
    </div>
  );
}
