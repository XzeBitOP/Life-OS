"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Block = { start: string; end: string; kind: string; label: string };
type Day = {
  date: string;
  name: string;
  summary: string;
  blocks: Block[];
  gymStart: string | null;
  gymEnd: string | null;
  gymOptional: boolean;
  questOpen: string;
  questDeadline: string;
  sleepStart: string | null;
  sleepEnd: string | null;
  tubeStart: string | null;
  override: { note: string; swapped_to_tube: boolean } | null;
};
type Equipment = { id: string; name: string; location: string; confirmed: boolean; notes: string };
type View = {
  today: string;
  now: string;
  current: Block | null;
  canNotify: boolean;
  days: Day[];
  equipment: Equipment[];
  sleep: { start: string; end: string; days: number[] };
};

export default function SchedulePage() {
  const { data, reload } = useApi<View>("/api/schedule");
  const [message, setMessage] = useState("");
  const [equipName, setEquipName] = useState("");
  const [equipLocation, setEquipLocation] = useState("gym");

  async function override(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/schedule/override", {
      localDate: form.get("date"),
      note: form.get("note"),
      questDeadline: form.get("deadline") || undefined,
      gymStart: form.get("gymStart") || undefined,
      gymEnd: form.get("gymEnd") || undefined,
      gymCancelled: form.get("cancelGym") === "on",
    });
    setMessage("Day override saved.");
    await reload();
  }

  async function saveDeadlines(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const form = new FormData(event.currentTarget);
    const template = await fetch("/api/schedule").then((res) => res.json()) as View & { template: Array<Record<string, unknown>> };
    const days = template.template.map((day) => ({
      ...day,
      questDeadline: String(form.get(`deadline-${day.weekday}`) || day.questDeadline),
      questOpen: String(form.get(`open-${day.weekday}`) || day.questOpen),
      gymStart: String(form.get(`gymStart-${day.weekday}`) || "") || null,
      gymEnd: String(form.get(`gymEnd-${day.weekday}`) || "") || null,
    }));
    await post("/api/schedule/template", { days });
    setMessage("Weekly template saved.");
    await reload();
  }

  if (!data) return <p>Loading schedule…</p>;

  return (
    <div className="stack">
      <Panel title="Weekly schedule">
        <p className="sys-muted">All times IST. Today {data.today} · {data.now}. {data.current ? data.current.label : "No block"}.</p>
        <p>{data.canNotify ? "Awake window. Quest reminders may arrive, including during hospital shifts." : "Quiet hours. Craving SOS stays available."}</p>
        {message ? <p className="sys-ok">{message}</p> : null}
      </Panel>
      {data.days.map((day) => (
        <Panel key={day.date} title={`${day.name} ${day.date}`}>
          <p>{day.summary}</p>
          <p className="sys-muted">Quest opens {day.questOpen}. Deadline {day.questDeadline}. {day.gymStart ? `Gym ${day.gymStart}–${day.gymEnd}${day.gymOptional ? " optional" : ""}.` : "No gym slot."} {day.tubeStart ? `Tube ${day.tubeStart}.` : ""} {day.sleepStart ? `Sleep quiet ${day.sleepStart}–${day.sleepEnd}.` : ""}</p>
          {day.blocks.map((block) => (
            <p key={`${day.date}-${block.start}-${block.label}`}>{block.start}–{block.end} · {block.label}</p>
          ))}
          {day.override && (day.override.note || day.override.swapped_to_tube) ? <p className="sys-muted">Override: {day.override.note}{day.override.swapped_to_tube ? " · tube swap" : ""}</p> : null}
        </Panel>
      ))}
      <Panel title="One-day override">
        <form className="stack" onSubmit={override}>
          <Field label="Date"><input className="sys-input" type="date" name="date" defaultValue={data.today} /></Field>
          <Field label="Note"><input className="sys-input" name="note" /></Field>
          <Field label="Quest deadline"><input className="sys-input" name="deadline" placeholder="19:30" /></Field>
          <Field label="Gym start"><input className="sys-input" name="gymStart" placeholder="11:00" /></Field>
          <Field label="Gym end"><input className="sys-input" name="gymEnd" placeholder="12:30" /></Field>
          <label className="row"><input type="checkbox" name="cancelGym" /> Cancel gym for this day</label>
          <button className="sys-btn" type="submit">Save override</button>
        </form>
        <button className="sys-btn primary" type="button" onClick={() => void post("/api/schedule/swap", { localDate: data.today }).then(() => { setMessage("Gym missed. Swapped to the tube workout."); void reload(); })}>
          Gym missed → swap to tube workout
        </button>
      </Panel>
      <Panel title="Edit weekly template">
        <form className="stack" onSubmit={saveDeadlines}>
          {data.days.map((day) => (
            <div className="stack" key={`edit-${day.date}`}>
              <strong>{day.name}</strong>
              <div className="row">
                <input type="hidden" name={`weekday-${day.date}`} value={day.name} />
                <input className="sys-input" name={`open-${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].indexOf(day.name)}`} defaultValue={day.questOpen} aria-label={`${day.name} quest open`} />
                <input className="sys-input" name={`deadline-${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].indexOf(day.name)}`} defaultValue={day.questDeadline} aria-label={`${day.name} deadline`} />
                <input className="sys-input" name={`gymStart-${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].indexOf(day.name)}`} defaultValue={day.gymStart ?? ""} aria-label={`${day.name} gym start`} />
                <input className="sys-input" name={`gymEnd-${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].indexOf(day.name)}`} defaultValue={day.gymEnd ?? ""} aria-label={`${day.name} gym end`} />
              </div>
            </div>
          ))}
          <p className="sys-muted">Each row is quest open, deadline, gym start, gym end.</p>
          <button className="sys-btn" type="submit">Save template</button>
        </form>
      </Panel>
      <Panel title="Night sleep">
        <p>Usual sleep is {data.sleep.start}–{data.sleep.end}. Change quiet hours in Settings. Hospital shifts stay usable for study, reading, content, and quests. The 06:00 tube workout follows waking.</p>
      </Panel>
      <Panel title="Equipment">
        <p className="sys-muted">Gym list is seeded as to be confirmed. Home and hospital sessions use the resistance tube and yoga mat.</p>
        {data.equipment.map((item) => (
          <p key={item.id}>{item.location}: {item.name} · {item.confirmed ? "confirmed" : item.notes || "to be confirmed"}</p>
        ))}
        <div className="row">
          <input className="sys-input" value={equipName} onChange={(e) => setEquipName(e.target.value)} placeholder="Equipment" />
          <select className="sys-select" value={equipLocation} onChange={(e) => setEquipLocation(e.target.value)}>
            <option value="gym">Gym</option>
            <option value="home">Home</option>
            <option value="hospital">Hospital</option>
          </select>
          <button className="sys-btn" type="button" onClick={() => void post("/api/schedule/equipment", { items: [{ name: equipName, location: equipLocation, confirmed: true, notes: "" }] }).then(() => { setEquipName(""); void reload(); })}>Add</button>
        </div>
      </Panel>
    </div>
  );
}
