"use client";

import { useEffect, useState } from "react";
import { CigaretteLogger, type CigaretteView } from "@/components/cigarette-logger";
import { Field, Panel, post, useApi } from "@/components/ui";
import { useSystemSound } from "@/components/shell";

const TRIGGERS = ["stress", "after a shift", "social", "boredom", "after a meal", "other"];

export default function SosPage() {
  const [kind, setKind] = useState<"smoking" | "energy" | null>(null);
  const [left, setLeft] = useState(90);
  const [phase, setPhase] = useState<"choose" | "breathe" | "log" | "done">("choose");
  const [trigger, setTrigger] = useState("stress");
  const [note, setNote] = useState("");
  const [intensity, setIntensity] = useState(6);
  const [result, setResult] = useState("");
  const sound = useSystemSound();
  const cigarettes = useApi<CigaretteView>("/api/smoking");

  useEffect(() => {
    if (phase !== "breathe") return;
    sound.chime();
    const timer = setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          clearInterval(timer);
          setPhase("log");
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // The chime should fire once when the breathing quest starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const cycle = left % 12;
  const cue = cycle >= 8 ? "INHALE" : cycle >= 4 ? "HOLD" : "EXHALE";

  async function save(resisted: boolean) {
    const data = await post<{ xp: number; unlocked: Array<{ name: string }> }>("/api/sos", {
      kind,
      trigger,
      note,
      intensity,
      resisted,
    });
    if (resisted) sound.quest();
    if (data.unlocked?.length) sound.level();
    setResult(
      resisted
        ? `Logged. You rode it out. +${data.xp} XP.${data.unlocked?.length ? ` Title unlocked: ${data.unlocked.map((item) => item.name).join(", ")}.` : ""}`
        : "Logged honestly. One slip does not erase the attempt. The next craving can still be delayed.",
    );
    setPhase("done");
    if (kind === "smoking" && !resisted) void cigarettes.reload();
  }

  return (
    <div className="stack">
      <Panel title="Cigarettes">
        {cigarettes.data ? (
          <CigaretteLogger data={cigarettes.data} onChange={(next) => cigarettes.setData(next)} />
        ) : (
          <p className="sys-muted">{cigarettes.error || "Loading cigarette count…"}</p>
        )}
      </Panel>
      <Panel title="Craving SOS">
        {phase === "choose" && (
          <div className="stack">
            <p>Pick the craving. Then a 90-second breathing quest starts.</p>
            <button className="sys-btn danger" type="button" onClick={() => { setKind("smoking"); setLeft(90); setPhase("breathe"); }}>Cigarette</button>
            <button className="sys-btn" type="button" onClick={() => { setKind("energy"); setLeft(90); setPhase("breathe"); }}>Energy drink</button>
          </div>
        )}
        {phase === "breathe" && (
          <div className="stack" style={{ textAlign: "center" }}>
            <div className="sys-kicker">Breathing quest</div>
            <div className="sys-title" style={{ fontSize: "3rem" }}>{left}</div>
            <p className="sys-title">{cue}</p>
            <p className="sys-muted">Stay with the count. The decision waits until the quest ends.</p>
          </div>
        )}
        {phase === "log" && (
          <div className="stack">
            <p>Quest complete. Log what happened.</p>
            <Field label="Trigger">
              <select className="sys-select" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
                {TRIGGERS.map((item) => <option key={item}>{item}</option>)}
              </select>
            </Field>
            <Field label="Note"><input className="sys-input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <Field label="Intensity 1-10"><input className="sys-input" type="number" min={1} max={10} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} /></Field>
            <button className="sys-btn primary" type="button" onClick={() => void save(true)}>I resisted</button>
            <button className="sys-btn danger" type="button" onClick={() => void save(false)}>I gave in</button>
          </div>
        )}
        {phase === "done" && <p>{result}</p>}
      </Panel>
    </div>
  );
}
