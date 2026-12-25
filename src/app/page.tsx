"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { CigaretteLogger, type CigaretteView } from "@/components/cigarette-logger";
import { Field, Panel, post, useApi } from "@/components/ui";
import { inr } from "@/components/ui";

type Dash = {
  profile: { onboarded: boolean; display_name: string };
  date: string;
  shift: { type: string; fatigue: number; extended: boolean; emergency: boolean; availableMinutes: number | null } | null;
  completedCount: number;
  pendingCount: number;
  dailyXp: number;
  dailyEarnedPaise: number;
  balance: { availablePaise: number; earnedPaise: number; spentPaise: number; capPaise: number };
  weeklyConsistency: number;
  smokeFreeStreak: number;
  energyFreeStreak: number;
  gymWeek: number;
  gymTarget: number;
  studyMinutes: number;
  studyTarget: number;
  publishedWeek: number;
  contentTarget: number;
  sadhana: { completed: boolean; minutes: number };
  message: string;
  commitments: Array<{ name: string; status: string }>;
  titles?: { titles: Array<{ key: string; name: string; unlocked_at: string | null }>; equippedKey: string | null };
  dailyQuest?: { status: string; walletLocked: boolean };
  status: {
    level: number;
    job: string;
    title: string;
    name: string;
    hp: number;
    hpMax: number;
    mp: number;
    mpMax: number;
    fatigue: number;
    str: number;
    agi: number;
    per: number;
    vit: number;
    int: number;
    abilityPoints: number;
    xp: number;
  };
};

export default function StatusPage() {
  const { data, error, loading, reload } = useApi<Dash>("/api/dashboard");
  const cigarettes = useApi<CigaretteView>("/api/smoking");
  const [sos, setSos] = useState(false);

  if (loading) return <p className="sys-muted">Loading status…</p>;
  if (error || !data) return <p className="sys-red">{error || "No data."}</p>;
  if (!data.profile.onboarded) return <Onboarding onDone={() => void reload()} />;

  const s = data.status;
  return (
    <div className="stack">
      <Panel title="Cigarettes">
        {cigarettes.data ? (
          <CigaretteLogger data={cigarettes.data} onChange={(next) => cigarettes.setData(next)} />
        ) : (
          <p className="sys-muted">{cigarettes.error || "Loading cigarette count…"}</p>
        )}
      </Panel>

      <Panel title="Status">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div>
            <div className="sys-kicker">Level</div>
            <div className="sys-title" style={{ fontSize: "2.6rem" }}>{s.level}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div>{s.name}</div>
            <div className="sys-muted">JOB: {s.job}</div>
            <div className="sys-muted">TITLE: {s.title}</div>
          </div>
        </div>
        <div className="stack" style={{ marginTop: 14 }}>
          <Meter label="HP" value={s.hp} max={s.hpMax} />
          <Meter label="MP" value={s.mp} max={s.mpMax} />
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="sys-kicker">Fatigue</span>
            <span>{s.fatigue}</span>
          </div>
        </div>
        <div className="stat-grid" style={{ marginTop: 14 }}>
          <Stat label="STR" value={s.str} hint="Fitness" />
          <Stat label="VIT" value={s.vit} hint="Cessation" />
          <Stat label="AGI" value={s.agi} hint="Discipline" />
          <Stat label="INT" value={s.int} hint="Study" />
          <Stat label="PER" value={s.per} hint="Social" />
          <Stat label="XP" value={s.xp} hint="Total" />
        </div>
        <p className="sys-muted" style={{ marginTop: 12 }}>Available ability points: {s.abilityPoints}</p>
        {data.dailyQuest?.walletLocked ? <p className="sys-red">PENALTY ZONE. Spending wallet locked.</p> : null}
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="sys-kicker">Titles</div>
          {(data.titles?.titles ?? []).filter((title) => title.unlocked_at).map((title) => (
            <button
              key={title.key}
              className="sys-btn"
              type="button"
              onClick={() => void post("/api/titles/equip", { key: title.key }).then(() => reload())}
            >
              {data.titles?.equippedKey === title.key ? "Equipped: " : "Equip: "}{title.name}
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="Notification">
        <p>{data.message}</p>
        <p className="sys-muted">{data.date} · {data.shift ? `${data.shift.type} shift` : "No shift logged"}</p>
        <div className="row">
          <button className="sys-btn danger" type="button" onClick={() => setSos(true)}>Craving SOS</button>
          <Link className="sys-btn" href="/quests">Open quests</Link>
          <Link className="sys-btn" href="/shifts">Log shift</Link>
        </div>
      </Panel>

      <div className="two stack">
        <Panel title="Today">
          <p>Completed {data.completedCount} · Pending {data.pendingCount}</p>
          <p>Daily XP {data.dailyXp} · Earned today {inr(data.dailyEarnedPaise)}</p>
          <p>Spendable {inr(data.balance.availablePaise)} · Month cap {inr(data.balance.capPaise)}</p>
          <ul>
            {data.commitments.map((item) => (
              <li key={item.name}>{item.name}: {item.status.replaceAll("_", " ")}</li>
            ))}
          </ul>
        </Panel>
        <Panel title="Streaks">
          <p>Weekly consistency {data.weeklyConsistency}%</p>
          {cigarettes.data?.showStreak ? <p>Smoke-free {data.smokeFreeStreak} days</p> : <p>Cigarettes today {cigarettes.data?.today ?? "—"} / {cigarettes.data?.target ?? "—"}</p>}
          <p>Energy-drink-free {data.energyFreeStreak} days</p>
          <p>Gym {data.gymWeek}/{data.gymTarget} this week</p>
          <p>Study {data.studyMinutes}/{data.studyTarget} min</p>
          <p>Videos {data.publishedWeek}/{data.contentTarget} this week</p>
          <p>Sadhana {data.sadhana.completed ? `${data.sadhana.minutes} min` : "open"}</p>
        </Panel>
      </div>
      {sos ? <Sos onClose={() => { setSos(false); void cigarettes.reload(); }} cigarettes={cigarettes.data} onCigarettes={(next) => cigarettes.setData(next)} /> : null}
    </div>
  );
}

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="sys-kicker">{label}</span>
        <span>{value}/{max}</span>
      </div>
      <div className="bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div>
      <div className="sys-kicker">{label}</div>
      <div style={{ fontSize: "1.3rem" }}>{value}</div>
      <div className="sys-muted" style={{ fontSize: "0.75rem" }}>{hint}</div>
    </div>
  );
}

function Onboarding({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await post("/api/onboarding", {
        name: form.get("name"),
        displayName: form.get("displayName"),
        settings: {
          monthlyCapPaise: Number(form.get("cap")) * 100,
          gymTargetPerWeek: Number(form.get("gym")),
          studyTargetMinutes: Number(form.get("study")),
          contentTargetPerWeek: Number(form.get("content")),
          sadhanaTargetMinutes: Number(form.get("sadhana")),
          sadhanaMinimumMinutes: Number(form.get("sadhanaMin")),
          smokingBaseline: Number(form.get("cigs")),
          smokingQuitDate: form.get("quit"),
          weddingDate: form.get("wedding"),
          energyQuitDate: form.get("energy"),
          fitnessDeadline: form.get("fitness"),
        },
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    }
  }
  return (
    <Panel title="Onboarding">
      <p className="sys-muted">Initial values from the plan. Edit anything before you enter.</p>
      <form className="stack" onSubmit={submit}>
        <Field label="Name"><input className="sys-input" name="name" defaultValue="Kenil" /></Field>
        <Field label="Display name"><input className="sys-input" name="displayName" defaultValue="Dr. Kenil Shah" /></Field>
        <Field label="Monthly earning cap (₹)"><input className="sys-input" name="cap" type="number" defaultValue={20000} /></Field>
        <Field label="Gym sessions / week"><input className="sys-input" name="gym" type="number" defaultValue={5} /></Field>
        <Field label="Study minutes / day"><input className="sys-input" name="study" type="number" defaultValue={45} /></Field>
        <Field label="Videos / week"><input className="sys-input" name="content" type="number" defaultValue={5} /></Field>
        <Field label="Sadhana target minutes"><input className="sys-input" name="sadhana" type="number" defaultValue={20} /></Field>
        <Field label="Sadhana minimum minutes"><input className="sys-input" name="sadhanaMin" type="number" defaultValue={15} /></Field>
        <Field label="Current cigarettes / day"><input className="sys-input" name="cigs" type="number" defaultValue={20} /></Field>
        <Field label="Smoking quit date"><input className="sys-input" name="quit" type="date" defaultValue="2027-01-23" /></Field>
        <Field label="Wedding"><input className="sys-input" name="wedding" type="date" defaultValue="2027-02-02" /></Field>
        <Field label="Energy drink quit date"><input className="sys-input" name="energy" type="date" defaultValue="2026-12-27" /></Field>
        <Field label="Fitness deadline"><input className="sys-input" name="fitness" type="date" defaultValue="2027-06-30" /></Field>
        {error ? <p className="sys-red">{error}</p> : null}
        <button className="sys-btn primary" type="submit">Accept the system</button>
      </form>
    </Panel>
  );
}

function Sos({
  onClose,
  cigarettes,
  onCigarettes,
}: {
  onClose: () => void;
  cigarettes: CigaretteView | null;
  onCigarettes: (next: CigaretteView) => void;
}) {
  const [result, setResult] = useState("");
  const [id, setId] = useState("");
  const [left, setLeft] = useState(0);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = await post<{ id: string; intervention: string }>("/api/smoking/sos", {
      trigger: form.get("trigger"),
      intensity: Number(form.get("intensity")),
      emotion: form.get("emotion"),
      nrtAvailable: form.get("nrt") === "yes",
    });
    setId(data.id);
    setResult(data.intervention);
    setLeft(600);
    const timer = setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          clearInterval(timer);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
  }
  return (
    <div className="modal-back">
      <div className="modal stack">
        <div className="modal-head"><div className="bang">!</div><h2 className="sys-title">Craving SOS</h2></div>
        {!result ? (
          <form className="stack" onSubmit={submit}>
            <Field label="What triggered it?"><input className="sys-input" name="trigger" required /></Field>
            <Field label="Intensity 1-10"><input className="sys-input" name="intensity" type="number" min={1} max={10} defaultValue={6} /></Field>
            <Field label="Bored, stressed, tired, frustrated, or social?"><input className="sys-input" name="emotion" /></Field>
            <Field label="Replacement available?">
              <select className="sys-select" name="nrt" defaultValue="no"><option value="yes">Yes</option><option value="no">No</option></select>
            </Field>
            <button className="sys-btn primary" type="submit">Intervene</button>
          </form>
        ) : (
          <>
            <p>{result}</p>
            <p className="sys-kicker">Delay {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
            <p className="sys-muted">Breathe slowly. Drink water. Walk if you can. Use your planned replacement only if it is due.</p>
            <button className="sys-btn" type="button" onClick={() => void post("/api/smoking/follow-up", { id, outcome: "held", followUp: "Completed the delay." })}>I held</button>
          </>
        )}
        {cigarettes ? <CigaretteLogger data={cigarettes} onChange={onCigarettes} /> : null}
        <button className="sys-btn" type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
