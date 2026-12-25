"use client";

import { FormEvent } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Energy = {
  quitDate: string;
  todayCount: number;
  education: string;
  logs: Array<{ brand: string; kind: string; caffeine_mg: number | null; local_date: string; trigger: string }>;
};

export default function EnergyPage() {
  const { data, reload } = useApi<Energy>("/api/energy");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/energy/log", {
      kind: form.get("kind"),
      brand: form.get("brand"),
      serving: form.get("serving"),
      caffeineMg: form.get("caffeine"),
      trigger: form.get("trigger"),
      craving: form.get("craving"),
      rupees: form.get("rupees"),
      notes: form.get("notes"),
    });
    event.currentTarget.reset();
    await reload();
  }

  return (
    <div className="stack">
      <Panel title="Energy drink freedom">
        <p>Quit target {data?.quitDate}. Energy drinks today: {data?.todayCount ?? 0}.</p>
        <p className="sys-muted">{data?.education}</p>
        <form className="stack" onSubmit={submit}>
          <Field label="Kind">
            <select className="sys-select" name="kind" defaultValue="energy_drink">
              <option value="energy_drink">Energy drink</option>
              <option value="coffee">Coffee</option>
              <option value="other">Other caffeine</option>
            </select>
          </Field>
          <Field label="Brand"><input className="sys-input" name="brand" /></Field>
          <Field label="Serving"><input className="sys-input" name="serving" placeholder="250 ml" /></Field>
          <Field label="Caffeine mg"><input className="sys-input" name="caffeine" type="number" /></Field>
          <Field label="Trigger"><input className="sys-input" name="trigger" /></Field>
          <Field label="Craving 1-10"><input className="sys-input" name="craving" type="number" min={1} max={10} /></Field>
          <Field label="Money spent ₹"><input className="sys-input" name="rupees" type="number" /></Field>
          <Field label="Notes"><textarea className="sys-textarea" name="notes" /></Field>
          <button className="sys-btn primary" type="submit">Log intake</button>
        </form>
      </Panel>
      <Panel title="Log">
        {(data?.logs ?? []).map((row, index) => (
          <p key={index}>{String(row.local_date).slice(0, 10)} · {row.kind} · {row.brand} · {row.caffeine_mg ?? "?"} mg · {row.trigger}</p>
        ))}
      </Panel>
    </div>
  );
}
