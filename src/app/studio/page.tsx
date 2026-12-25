"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Content = {
  publishedWeek: number;
  stages: string[];
  items: Array<{ id: string; topic: string; platform: string; stage: string; link: string; notes: string }>;
};

export default function StudioPage() {
  const { data, reload } = useApi<Content>("/api/content");
  const [message, setMessage] = useState("");

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/content", { topic: form.get("topic"), platform: form.get("platform"), hook: form.get("hook") });
    event.currentTarget.reset();
    await reload();
  }

  async function move(id: string, stage: string) {
    const link = stage === "PUBLISHED" ? window.prompt("Publication link, or leave blank to confirm manually") ?? "" : "";
    const confirmed = stage === "PUBLISHED" ? window.confirm("Confirm this video is published?") : false;
    try {
      const result = await post<{ reward?: { awarded: boolean; amountPaise: number } }>("/api/content/move", { id, stage, link, confirmed: confirmed || Boolean(link) });
      if (result.reward?.awarded) setMessage(`Publication rewarded ₹${result.reward.amountPaise / 100}.`);
      await reload();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not move item.");
    }
  }

  return (
    <div className="stack">
      <Panel title="Content studio">
        <p>Published this week: {data?.publishedWeek ?? 0} / 5. An idea is not a published video.</p>
        {message ? <p>{message}</p> : null}
        <form className="stack" onSubmit={add}>
          <Field label="Topic"><input className="sys-input" name="topic" required /></Field>
          <Field label="Platform"><input className="sys-input" name="platform" /></Field>
          <Field label="Hook"><input className="sys-input" name="hook" /></Field>
          <button className="sys-btn primary" type="submit">Add idea</button>
        </form>
      </Panel>
      <div className="kanban">
        {(data?.stages ?? []).map((stage) => (
          <Panel key={stage} title={stage}>
            {(data?.items ?? []).filter((item) => item.stage === stage).map((item) => (
              <div key={item.id} className="stack" style={{ marginBottom: 10 }}>
                <strong>{item.topic}</strong>
                <span className="sys-muted">{item.platform}</span>
                <select className="sys-select" defaultValue={item.stage} onChange={(e) => void move(item.id, e.target.value)}>
                  {(data?.stages ?? []).map((option) => <option key={option}>{option}</option>)}
                </select>
              </div>
            ))}
          </Panel>
        ))}
      </div>
    </div>
  );
}
