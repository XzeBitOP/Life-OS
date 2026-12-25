"use client";

import { FormEvent, useEffect, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Study = {
  topics: Array<{ id: string; subject: string; topic: string }>;
  sessions: Array<{ subject: string; topic: string; minutes: number; notes: string; active_recall: boolean; quiz_score: number | null }>;
};

export default function StudyPage() {
  const { data, reload } = useApi<Study>("/api/study");
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);
  const [aid, setAid] = useState("");

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/study/session", {
      subject: form.get("subject"),
      topic: form.get("topic"),
      minutes: Number(form.get("minutes") || Math.round(seconds / 60)),
      notes: form.get("notes"),
      activeRecall: form.get("recall") === "on",
      quizScore: form.get("quiz"),
      quality: form.get("quality"),
      completed: true,
    });
    setRunning(false);
    await reload();
  }

  return (
    <div className="stack">
      <Panel title="Study">
        <p className="sys-muted">Daily target 45 minutes. Quality matters more than an open tab. Study help is educational, not clinical advice.</p>
        <p className="sys-title">{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</p>
        <div className="row">
          <button className="sys-btn" type="button" onClick={() => setRunning(true)}>Start</button>
          <button className="sys-btn" type="button" onClick={() => setRunning(false)}>Pause</button>
        </div>
        <form className="stack" onSubmit={save}>
          <Field label="Subject"><input className="sys-input" name="subject" required /></Field>
          <Field label="Topic"><input className="sys-input" name="topic" required /></Field>
          <Field label="Minutes"><input className="sys-input" name="minutes" type="number" placeholder={String(Math.round(seconds / 60) || 45)} /></Field>
          <Field label="Notes"><textarea className="sys-textarea" name="notes" required /></Field>
          <label className="row"><input type="checkbox" name="recall" /> Active recall done</label>
          <Field label="Quiz score"><input className="sys-input" name="quiz" type="number" /></Field>
          <Field label="Quality 1-5"><input className="sys-input" name="quality" type="number" min={1} max={5} /></Field>
          <button className="sys-btn primary" type="submit">Save session</button>
        </form>
        <div className="row">
          {["revision", "flashcards", "questions"].map((kind) => (
            <button key={kind} className="sys-btn" type="button" onClick={() => void post<{ text: string }>("/api/study/aid", { kind }).then((res) => setAid(res.text))}>
              {kind}
            </button>
          ))}
        </div>
        {aid ? <p>{aid}</p> : null}
      </Panel>
      <Panel title="Sessions">
        {(data?.sessions ?? []).map((row, index) => (
          <p key={index}>{row.subject} · {row.topic} · {row.minutes} min {row.active_recall ? "· recall" : ""}</p>
        ))}
      </Panel>
    </div>
  );
}
