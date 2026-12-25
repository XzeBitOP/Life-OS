"use client";

import { FormEvent, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type Social = {
  missions: Array<{ id: string; title: string; detail: string; status: string; level: number }>;
  sessions: Array<{ feedback: string; minutes: number }>;
};

export default function SocialPage() {
  const { data, reload } = useApi<Social>("/api/social");
  const [feedback, setFeedback] = useState("");
  const [scenario, setScenario] = useState("Meeting someone new");
  const [chat, setChat] = useState<Array<{ role: string; content: string }>>([]);
  const [line, setLine] = useState("");

  async function speak(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await post<{ feedback: string }>("/api/social/speaking", {
      minutes: Number(form.get("minutes")),
      transcript: form.get("transcript"),
    });
    setFeedback(result.feedback);
    await reload();
  }

  function listen() {
    const Speech = (window as unknown as { webkitSpeechRecognition?: new () => { start: () => void; onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void } }).webkitSpeechRecognition;
    if (!Speech) {
      setFeedback("Speech recognition is not available in this browser. Paste or type a transcript instead. Pitch and tone are not measured.");
      return;
    }
    const rec = new Speech();
    rec.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript ?? "";
      const area = document.querySelector<HTMLTextAreaElement>("textarea[name=transcript]");
      if (area) area.value = text;
    };
    rec.start();
  }

  async function send() {
    const history = [...chat, { role: "user", content: line }];
    setChat(history);
    setLine("");
    const reply = await post<{ text: string }>("/api/social/converse", { scenario, history });
    setChat([...history, { role: "assistant", content: reply.text }]);
  }

  return (
    <div className="stack">
      <Panel title="Vocal practice">
        <p className="sys-muted">Feedback uses the transcript only. It does not measure pitch, tone, or vocal quality.</p>
        <form className="stack" onSubmit={speak}>
          <Field label="Minutes"><input className="sys-input" name="minutes" type="number" defaultValue={10} /></Field>
          <Field label="Transcript"><textarea className="sys-textarea" name="transcript" /></Field>
          <div className="row">
            <button className="sys-btn" type="button" onClick={listen}>Dictate</button>
            <button className="sys-btn primary" type="submit">Save practice</button>
          </div>
        </form>
        {feedback ? <p>{feedback}</p> : null}
      </Panel>
      <Panel title="Conversation training">
        <select className="sys-select" value={scenario} onChange={(e) => setScenario(e.target.value)}>
          {["Meeting someone new", "Talking to a colleague", "Starting a conversation at a gathering", "Keeping a conversation flowing", "Handling awkward silence"].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        {chat.map((item, index) => <p key={index}><strong>{item.role}:</strong> {item.content}</p>)}
        <div className="row">
          <input className="sys-input" value={line} onChange={(e) => setLine(e.target.value)} />
          <button className="sys-btn" type="button" onClick={() => void send()}>Say</button>
        </div>
      </Panel>
      <Panel title="Exposure missions">
        <p className="sys-muted">These are practice, not a scoreboard. Skip anything that feels unsafe or forced.</p>
        {(data?.missions ?? []).map((mission) => (
          <div key={mission.id} className="stack" style={{ marginBottom: 10 }}>
            <strong>{mission.title}</strong>
            <span className="sys-muted">{mission.detail} · {mission.status}</span>
            {mission.status !== "completed" ? (
              <button className="sys-btn" type="button" onClick={() => void post("/api/social/complete", { id: mission.id, reflection: "Done." }).then(() => reload())}>
                I did this
              </button>
            ) : null}
          </div>
        ))}
      </Panel>
      <Panel title="Openness and dating">
        <p>Practise saying what you feel, what you want, and where your boundary is. Dating work here is about compatibility and honesty, not tactics.</p>
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void post("/api/social/note", { kind: form.get("kind"), body: form.get("body") }).then(() => reload());
        }}>
          <select className="sys-select" name="kind" defaultValue="openness">
            <option value="openness">Emotional openness</option>
            <option value="dating">Dating reflection</option>
            <option value="boundary">Boundary</option>
          </select>
          <textarea className="sys-textarea" name="body" required />
          <button className="sys-btn" type="submit">Save note</button>
        </form>
      </Panel>
    </div>
  );
}
