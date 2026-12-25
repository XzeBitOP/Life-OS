"use client";

import { useState } from "react";
import { useSystemSound } from "@/components/shell";
import { Panel, post, useApi } from "@/components/ui";

type Item = {
  log_id: string;
  name: string;
  status: string;
  description: string;
  completion_criteria: string;
  target_minutes: number | null;
  money_reward_paise: number;
  xp_reward: number;
  slug: string;
};

export default function QuestsPage() {
  const { data, error, loading, reload } = useApi<{ date: string; items: Item[] }>("/api/commitments");
  const quest = useApi<{
    status: string;
    deadline: string;
    deadlineLabel?: string;
    gymWindow?: string | null;
    walletLocked: boolean;
    recoveryTitle: string;
    restDaysUsed: number;
    restDayLimit: number;
    items: Array<{ label: string; done: boolean; status: string }>;
  }>("/api/daily-quest");
  const [note, setNote] = useState<Record<string, string>>({});
  const [minutes, setMinutes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const sound = useSystemSound();

  async function update(item: Item, status: string) {
    setMessage("");
    try {
      const result = await post<{ reward?: { awarded: boolean; amountPaise: number; reason: string }; levelUp?: boolean }>(
        "/api/commitments/status",
        {
          logId: item.log_id,
          status,
          minutes: minutes[item.log_id] ? Number(minutes[item.log_id]) : undefined,
          notes: note[item.log_id] || "",
          reason: "manual",
        },
      );
      if (status === "completed" || status === "partially_completed") sound.quest();
      if (result.levelUp) sound.level();
      if (result.reward?.awarded) setMessage(`Earned ₹${result.reward.amountPaise / 100}.`);
      else if (result.reward?.reason === "rest_day") setMessage("Logged. No gym reward on a planned rest day.");
      else if (result.reward?.reason === "duplicate") setMessage("Already rewarded for this activity.");
      else if (result.reward?.reason === "cap") setMessage("Monthly earning cap reached.");
      await reload();
      await quest.reload();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not update.");
    }
  }

  if (loading) return <p>Loading quests…</p>;
  if (error || !data) return <p className="sys-red">{error}</p>;

  return (
    <div className="stack">
      <Panel title="Daily Quest">
        <p className="sys-kicker">{quest.data?.status ?? "loading"}</p>
        <p className="sys-muted">Deadline {quest.data?.deadlineLabel ?? ""} IST{quest.data?.gymWindow ? ` · gym ${quest.data.gymWindow}` : ""}</p>
        <button className="sys-btn" type="button" onClick={() => void post("/api/schedule/swap", {}).then(() => quest.reload())}>Gym missed → swap to tube workout</button>
        {(quest.data?.items ?? []).map((item) => (
          <p key={item.label}>{item.done ? "DONE" : "OPEN"} · {item.label}</p>
        ))}
        {quest.data?.walletLocked ? <p className="sys-red">PENALTY ZONE. Spending is locked. Recovery: {quest.data.recoveryTitle}</p> : null}
        <div className="row">
          <button className="sys-btn" type="button" onClick={() => void post("/api/daily-quest/rest", { reason: "Recovery rest day" }).then(() => quest.reload())}>
            Rest day pass ({quest.data?.restDaysUsed ?? 0}/{quest.data?.restDayLimit ?? 4})
          </button>
          {quest.data?.walletLocked ? (
            <button className="sys-btn primary" type="button" onClick={() => {
              const note = window.prompt("What did you complete for the recovery quest?") || "";
              void post("/api/daily-quest/recovery", { note }).then(() => quest.reload());
            }}>Finish recovery quest</button>
          ) : null}
        </div>
      </Panel>
      <Panel title="Quests">
        <p className="sys-muted">{data.date}. Completing a quest is a manual action. The system does not mark work done for you.</p>
        {message ? <p className="sys-ok">{message}</p> : null}
        <button className="sys-btn" type="button" onClick={() => void post("/api/day/close").then(() => reload())}>
          Close smoke and energy checks
        </button>
      </Panel>
      {data.items.map((item) => (
        <Panel key={item.log_id}>
          <div className="sys-kicker">{item.status.replaceAll("_", " ")}</div>
          <h3 style={{ margin: "6px 0" }}>{item.name}</h3>
          <p className="sys-muted">{item.description}</p>
          <p>{item.completion_criteria}</p>
          <p className="sys-muted">XP {item.xp_reward} · ₹{item.money_reward_paise / 100}</p>
          <input className="sys-input" placeholder="Minutes" value={minutes[item.log_id] || ""} onChange={(e) => setMinutes({ ...minutes, [item.log_id]: e.target.value })} />
          <textarea className="sys-textarea" placeholder="Notes or evidence" value={note[item.log_id] || ""} onChange={(e) => setNote({ ...note, [item.log_id]: e.target.value })} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="sys-btn primary" type="button" onClick={() => void update(item, "completed")}>Complete</button>
            <button className="sys-btn" type="button" onClick={() => void update(item, "partially_completed")}>Partial</button>
            <button className="sys-btn" type="button" onClick={() => void update(item, "in_progress")}>Start</button>
            <button className="sys-btn" type="button" onClick={() => void update(item, "excused")}>Excuse</button>
            <button className="sys-btn" type="button" onClick={() => void update(item, "rescheduled")}>Reschedule</button>
            <button className="sys-btn danger" type="button" onClick={() => void update(item, "missed")}>Missed</button>
          </div>
        </Panel>
      ))}
    </div>
  );
}
