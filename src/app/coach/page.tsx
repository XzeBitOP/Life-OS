"use client";

import { FormEvent, useState } from "react";
import { Panel, post, useApi } from "@/components/ui";

type History = {
  conversationId: string | null;
  messages: Array<{ role: string; content: string; model: string | null }>;
};

export default function CoachPage() {
  const { data, reload } = useApi<History>("/api/coach");
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function ask(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await post("/api/coach", { question, conversationId: data?.conversationId });
      setQuestion("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Coach unavailable.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <Panel title="Accountability">
        <p className="sys-muted">The coach reads only the records relevant to the question. It cannot change money or mark quests complete. If no OpenRouter key is set, replies come from local rules and say so by using the local model label.</p>
        {(data?.messages ?? []).map((message, index) => (
          <p key={index}><strong>{message.role}:</strong> {message.content}{message.model ? ` (${message.model})` : ""}</p>
        ))}
        <form className="stack" onSubmit={ask}>
          <textarea className="sys-textarea" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Why am I skipping the gym?" />
          <button className="sys-btn primary" disabled={pending} type="submit">{pending ? "Thinking" : "Ask"}</button>
        </form>
        {error ? <p className="sys-red">{error}</p> : null}
      </Panel>
    </div>
  );
}
