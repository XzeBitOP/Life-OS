"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

export default function ShiftsPage() {
  const { data, reload } = useApi<{ shifts: Array<Record<string, unknown>> }>("/api/shifts");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/shifts", {
      shiftType: form.get("shiftType"),
      startAt: form.get("startAt") || null,
      endAt: form.get("endAt") || null,
      reachedHomeAt: form.get("reachedHomeAt") || null,
      criticalInterruption: form.get("critical") === "on",
      extendedDuty: form.get("extended") === "on",
      sleepMinutes: form.get("sleep") || null,
      sleepKind: "night",
      fatigue: form.get("fatigue") || null,
      availableMinutes: form.get("available") || null,
      notes: form.get("notes"),
    });
    setMessage("Shift logged. Sleep is optional and is not a discipline score.");
    await reload();
  }

  return (
    <div className="stack">
      <Panel title="Shift intelligence">
        <p className="sys-muted">Usual sleep is about 23:30 to 06:00. Shifts are time-heavy, not automatically draining. Log sleep, energy, and fatigue as they happened. Hospital emergencies are not personal failures.</p>
        <form className="stack" onSubmit={submit}>
          <Field label="Shift type">
            <select className="sys-select" name="shiftType" defaultValue="day">
              {["off", "day", "night", "emergency", "on-call"].map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <Field label="Start"><input className="sys-input" type="datetime-local" name="startAt" /></Field>
          <Field label="End"><input className="sys-input" type="datetime-local" name="endAt" /></Field>
          <Field label="Reached home"><input className="sys-input" type="datetime-local" name="reachedHomeAt" /></Field>
          <label className="row"><input type="checkbox" name="critical" /> Critical patient interruption</label>
          <label className="row"><input type="checkbox" name="extended" /> Extended duty</label>
          <Field label="Sleep minutes (optional)"><input className="sys-input" name="sleep" type="number" /></Field>
          <Field label="Fatigue 0-10"><input className="sys-input" name="fatigue" type="number" min={0} max={10} /></Field>
          <Field label="Available minutes"><input className="sys-input" name="available" type="number" /></Field>
          <Field label="Notes"><textarea className="sys-textarea" name="notes" /></Field>
          <button className="sys-btn primary" type="submit">Save shift</button>
        </form>
        {message ? <p className="sys-ok">{message}</p> : null}
      </Panel>
      <Panel title="Recent shifts">
        {(data?.shifts ?? []).map((shift) => (
          <p key={String(shift.id)}>{String(shift.local_date).slice(0, 10)} · {String(shift.shift_type)} · fatigue {String(shift.fatigue ?? "—")}{shift.sleep_minutes ? ` · sleep ${String(shift.sleep_minutes)} min` : ""}</p>
        ))}
      </Panel>
    </div>
  );
}
