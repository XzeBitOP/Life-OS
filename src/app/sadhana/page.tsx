"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Sadhana = {
  target: number;
  minimum: number;
  streak: number;
  monthDone: number;
  logs: Array<{ local_date: string; minutes: number; completed: boolean }>;
};

export default function SadhanaPage() {
  const { data, reload } = useApi<Sadhana>("/api/sadhana");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await post<{ reward?: { awarded: boolean; amountPaise: number } }>("/api/sadhana", {
      minutes: Number(form.get("minutes")),
      notes: form.get("notes"),
      minimumOnly: form.get("minimum") === "on",
    });
    setMessage(result.reward?.awarded ? `Practice logged. Earned ₹${result.reward.amountPaise / 100}.` : "Practice logged.");
    await reload();
  }

  return (
    <div className="stack">
      <Panel title="Sadhana">
        <p>Target {data?.minimum}-{data?.target} minutes. Consistency is the objective. There is no monthly duration race.</p>
        <p>Streak {data?.streak ?? 0} · This month {data?.monthDone ?? 0} completed days</p>
        <form className="stack" onSubmit={submit}>
          <Field label="Minutes practised"><input className="sys-input" name="minutes" type="number" min={1} defaultValue={15} /></Field>
          <label className="row"><input type="checkbox" name="minimum" /> Minimum version</label>
          <Field label="Notes"><textarea className="sys-textarea" name="notes" /></Field>
          <button className="sys-btn primary" type="submit">Confirm practice</button>
        </form>
        {message ? <p className="sys-ok">{message}</p> : null}
      </Panel>
      <Panel title="Calendar">
        {(data?.logs ?? []).map((row) => (
          <p key={String(row.local_date)}>{String(row.local_date).slice(0, 10)} · {row.minutes} min · {row.completed ? "done" : "short"}</p>
        ))}
      </Panel>
    </div>
  );
}
