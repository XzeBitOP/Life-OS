"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, inr, post, useApi } from "@/components/ui";

type Economy = {
  disclaimer: string;
  balance: { earnedPaise: number; spentPaise: number; availablePaise: number; rolloverPaise: number; capPaise: number; remainingCapPaise: number; monthKey: string };
  ledger: Array<{ id: string; kind: string; amount_paise: number; category: string; description: string; local_date: string; essential: boolean }>;
  breakdown: Array<{ category: string; totalPaise: number }>;
  missions: Array<{ id: string; title: string; criteria: string; status: string; money_paise: number; xp: number; requires_approval: boolean }>;
  rules: Array<{ key: string; label: string; amount_paise: number }>;
};

function WalletLock() {
  const quest = useApi<{ walletLocked: boolean; recoveryTitle: string }>("/api/daily-quest");
  if (!quest.data?.walletLocked) return null;
  return <p className="sys-red">PENALTY ZONE. Reward spending is locked until the recovery quest is done: {quest.data.recoveryTitle}</p>;
}

export default function EconomyPage() {
  const { data, error, loading, reload } = useApi<Economy>("/api/economy");
  const [message, setMessage] = useState("");

  async function spend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await post("/api/economy/spend", {
        rupees: Number(form.get("rupees")),
        category: form.get("category"),
        description: form.get("description"),
        essential: form.get("essential") === "on",
      });
      setMessage("Expense recorded. Bank balance was not changed.");
      event.currentTarget.reset();
      await reload();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not record expense.");
    }
  }

  async function mission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/economy/mission", {
      title: form.get("title"),
      criteria: form.get("criteria"),
      xp: Number(form.get("xp") || 20),
      moneyPaise: Math.round(Number(form.get("rupees") || 0) * 100),
      deadline: form.get("deadline") || undefined,
      requiresApproval: form.get("approval") === "on",
    });
    event.currentTarget.reset();
    await reload();
  }

  if (loading) return <p>Loading ledger…</p>;
  if (error || !data) return <p className="sys-red">{error}</p>;
  const b = data.balance;

  return (
    <div className="stack">
      <Panel title="Earn & Spend">
        <p className="sys-muted">{data.disclaimer}</p>
        <WalletLock />
        <p>Month {b.monthKey}</p>
        <p>Earned {inr(b.earnedPaise)} · Spent {inr(b.spentPaise)}</p>
        <p>Available {inr(b.availablePaise)} · Rollover {inr(b.rolloverPaise)}</p>
        <p>Cap remaining {inr(b.remainingCapPaise)} of {inr(b.capPaise)}</p>
        {message ? <p>{message}</p> : null}
      </Panel>
      <Panel title="Record expense">
        <form className="stack" onSubmit={spend}>
          <Field label="Amount (₹)"><input className="sys-input" name="rupees" type="number" min="1" required /></Field>
          <Field label="Category">
            <select className="sys-select" name="category" defaultValue="food">
              {["protein", "food", "gym", "clothing", "shopping", "entertainment", "medical", "other"].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </Field>
          <Field label="Description"><input className="sys-input" name="description" required /></Field>
          <label className="row"><input type="checkbox" name="essential" /> Essential food, medicine, or basic necessity</label>
          <button className="sys-btn primary" type="submit">Log expense</button>
        </form>
      </Panel>
      <Panel title="Mission board">
        <form className="stack" onSubmit={mission}>
          <Field label="Title"><input className="sys-input" name="title" required /></Field>
          <Field label="Completion criteria"><input className="sys-input" name="criteria" required /></Field>
          <Field label="Reward (₹)"><input className="sys-input" name="rupees" type="number" defaultValue={0} /></Field>
          <Field label="XP"><input className="sys-input" name="xp" type="number" defaultValue={20} /></Field>
          <Field label="Deadline"><input className="sys-input" name="deadline" type="date" /></Field>
          <label className="row"><input type="checkbox" name="approval" /> Requires approval</label>
          <button className="sys-btn" type="submit">Add mission</button>
        </form>
        {data.missions.map((item) => (
          <div key={item.id} className="stack" style={{ marginTop: 10 }}>
            <strong>{item.title}</strong>
            <span className="sys-muted">{item.criteria} · {item.status}</span>
            {item.status !== "completed" ? (
              <button className="sys-btn" type="button" onClick={() => void post("/api/economy/mission/complete", { id: item.id, approved: true }).then(() => reload())}>
                Mark complete
              </button>
            ) : null}
          </div>
        ))}
      </Panel>
      <Panel title="Spending breakdown">
        {data.breakdown.length === 0 ? <p className="sys-muted">No spending this month.</p> : data.breakdown.map((row) => (
          <p key={row.category}>{row.category}: {inr(row.totalPaise)}</p>
        ))}
      </Panel>
      <Panel title="Ledger">
        {data.ledger.map((row) => (
          <p key={row.id}>{String(row.local_date).slice(0, 10)} · {row.kind} · {inr(row.amount_paise)} · {row.description}</p>
        ))}
      </Panel>
    </div>
  );
}
