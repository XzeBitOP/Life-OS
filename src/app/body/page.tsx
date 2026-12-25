"use client";

import { FormEvent, useEffect, useState } from "react";
import { Field, Panel, post, useApi } from "@/components/ui";

type PlanExercise = {
  id: string;
  name: string;
  category: string;
  target_sets: number;
  target_reps: number;
  target_weight_kg: string;
};

type Fitness = {
  exercises: Array<{ id: string; name: string; category: string }>;
  workouts: Array<{ id: string; local_date: string; title: string; kind: string; completed: boolean }>;
  measurements: Array<Record<string, unknown>>;
  photos: Array<{ id: string; caption: string; local_date: string }>;
  prs: Array<{ name: string; best_kg: string; best_reps: number }>;
  sets: Array<{ name: string; weight_kg: string; reps: number; local_date: string }>;
  plan?: { date: string; rest: boolean; label: string; exercises: PlanExercise[]; window?: string | null; location?: string; note?: string; swapAvailable?: boolean };
  split?: Array<{ key: string; label: string; groups: string[] }>;
};

type LoggedSet = { exerciseId: string; reps: number; weightKg: number };

export default function BodyPage() {
  const { data, reload } = useApi<Fitness>("/api/fitness");
  const [exerciseId, setExerciseId] = useState("");
  const [sets, setSets] = useState<LoggedSet[]>([]);
  const [message, setMessage] = useState("");
  const [logDate, setLogDate] = useState("");
  const [historyId, setHistoryId] = useState("");
  const [history, setHistory] = useState<Array<{ local_date: string; set_index: number; reps: number; weight_kg: string }>>([]);
  const [splitText, setSplitText] = useState("");

  useEffect(() => {
    if (data?.split && !splitText) {
      setSplitText(data.split.map((day) => `${day.label} | ${day.groups.join(", ")}`).join("\n"));
    }
  }, [data, splitText]);

  function loadPlan() {
    const planned = data?.plan?.exercises ?? [];
    const next: LoggedSet[] = [];
    for (const exercise of planned) {
      for (let i = 0; i < exercise.target_sets; i += 1) {
        next.push({
          exerciseId: exercise.id,
          reps: exercise.target_reps,
          weightKg: Number(exercise.target_weight_kg),
        });
      }
    }
    setSets(next);
  }

  async function saveWorkout(kind: string) {
    await post("/api/fitness/workout", {
      kind,
      title: kind === "rescue" ? "20-minute rescue" : data?.plan?.label || "Training",
      durationMinutes: kind === "rescue" ? 20 : 60,
      completed: true,
      localDate: logDate || undefined,
      sets,
    });
    setMessage(kind === "rescue" ? "Rescue workout logged. Do not train through pain." : "Workout logged.");
    setSets([]);
    await reload();
    if (historyId) await loadHistory(historyId);
  }

  async function loadHistory(id: string) {
    setHistoryId(id);
    if (!id) {
      setHistory([]);
      return;
    }
    const result = await fetch(`/api/fitness/history?exerciseId=${id}`).then((res) => res.json()) as { sets: typeof history };
    setHistory(result.sets ?? []);
  }

  async function saveSplit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const split = splitText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, index) => {
        const [label, groups] = line.split("|");
        return {
          key: `day-${index}`,
          label: (label || "").trim(),
          groups: (groups || "").split(",").map((item) => item.trim()).filter(Boolean),
        };
      });
    await post("/api/fitness/split", { split });
    setMessage("Training split saved.");
    await reload();
  }

  async function saveCardio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/fitness/cardio", {
      steps: Number(form.get("steps") || 0),
      minutes: Number(form.get("minutes") || 0),
      localDate: logDate || undefined,
    });
    setMessage("Cardio logged.");
    await reload();
  }

  async function measure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/fitness/measurement", {
      weightKg: form.get("weight"),
      waistCm: form.get("waist"),
      chestCm: form.get("chest"),
      armsCm: form.get("arms"),
      thighsCm: form.get("thighs"),
      bodyFatPct: form.get("fat"),
    });
    await reload();
  }

  async function photo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post("/api/fitness/photo", form);
    await reload();
  }

  return (
    <div className="stack">
      <Panel title="Today's plan">
        <p className="sys-muted">The AI plan uses a two-group split. Targets stay until you accept a weekly change. Sadhana is not part of this plan.</p>
        <p>{data?.plan?.rest ? "Rest or recovery day." : data?.plan?.label}</p>
        {data?.plan?.window ? <p className="sys-muted">Window {data.plan.window}. Location {data.plan.location}.</p> : null}
        {data?.plan?.note ? <p className="sys-muted">{data.plan.note}</p> : null}
        {data?.plan?.swapAvailable ? (
          <button className="sys-btn" type="button" onClick={() => void post("/api/schedule/swap", {}).then(() => reload())}>
            Gym missed → swap to tube workout
          </button>
        ) : null}
        {(data?.plan?.exercises ?? []).map((exercise) => (
          <p key={exercise.id}>
            {exercise.name}: {exercise.target_sets} × {exercise.target_reps} @ {exercise.target_weight_kg} kg
          </p>
        ))}
        <button className="sys-btn" type="button" onClick={loadPlan}>Load targets into the log</button>
      </Panel>
      <Panel title="Workout log">
        <p className="sys-muted">Deadline June 2027. Target about 5 sessions a week. Stop for significant pain or illness.</p>
        {message ? <p className="sys-ok">{message}</p> : null}
        <Field label="Session date">
          <input className="sys-input" type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} />
        </Field>
        <div className="row">
          <select className="sys-select" value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>
            <option value="">Exercise</option>
            {(data?.exercises ?? []).map((exercise) => (
              <option key={exercise.id} value={exercise.id}>{exercise.category}: {exercise.name}</option>
            ))}
          </select>
          <button className="sys-btn" type="button" onClick={() => {
            if (!exerciseId) return;
            const planned = data?.plan?.exercises.find((item) => item.id === exerciseId);
            setSets([...sets, {
              exerciseId,
              reps: planned?.target_reps ?? 8,
              weightKg: planned ? Number(planned.target_weight_kg) : 20,
            }]);
          }}>Add set</button>
        </div>
        {sets.map((set, index) => (
          <div className="row" key={`${set.exerciseId}-${index}`}>
            <span>{data?.exercises.find((item) => item.id === set.exerciseId)?.name}</span>
            <input className="sys-input" style={{ width: 80 }} type="number" value={set.reps} onChange={(e) => {
              const next = [...sets];
              next[index] = { ...set, reps: Number(e.target.value) };
              setSets(next);
            }} />
            <input className="sys-input" style={{ width: 90 }} type="number" value={set.weightKg} onChange={(e) => {
              const next = [...sets];
              next[index] = { ...set, weightKg: Number(e.target.value) };
              setSets(next);
            }} />
            <span className="sys-muted">kg</span>
          </div>
        ))}
        <div className="row">
          <button className="sys-btn primary" type="button" onClick={() => void saveWorkout("planned")}>Save session</button>
          <button className="sys-btn" type="button" onClick={() => void saveWorkout("rescue")}>20-min rescue</button>
        </div>
      </Panel>
      <Panel title="Exercise history">
        <select className="sys-select" value={historyId} onChange={(e) => void loadHistory(e.target.value)}>
          <option value="">Choose an exercise</option>
          {(data?.exercises ?? []).map((exercise) => (
            <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
          ))}
        </select>
        {history.map((row, index) => (
          <p key={`${row.local_date}-${index}`}>{String(row.local_date).slice(0, 10)} · set {row.set_index} · {row.weight_kg} kg × {row.reps}</p>
        ))}
      </Panel>
      <Panel title="Training split">
        <p className="sys-muted">One day per line: label | muscle groups. Gym weekdays cycle through this list.</p>
        <form className="stack" onSubmit={saveSplit}>
          <textarea className="sys-textarea" value={splitText} onChange={(e) => setSplitText(e.target.value)} />
          <button className="sys-btn" type="submit">Save split</button>
        </form>
      </Panel>
      <Panel title="Steps and cardio">
        <form className="stack" onSubmit={saveCardio}>
          <Field label="Steps"><input className="sys-input" name="steps" type="number" /></Field>
          <Field label="Cardio minutes"><input className="sys-input" name="minutes" type="number" /></Field>
          <button className="sys-btn" type="submit">Save cardio</button>
        </form>
      </Panel>
      <Panel title="Measurements">
        <form className="stack" onSubmit={measure}>
          <Field label="Weight kg"><input className="sys-input" name="weight" type="number" step="0.1" /></Field>
          <Field label="Waist cm"><input className="sys-input" name="waist" type="number" step="0.1" /></Field>
          <Field label="Chest cm"><input className="sys-input" name="chest" type="number" step="0.1" /></Field>
          <Field label="Arms cm"><input className="sys-input" name="arms" type="number" step="0.1" /></Field>
          <Field label="Thighs cm"><input className="sys-input" name="thighs" type="number" step="0.1" /></Field>
          <Field label="Body fat estimate %"><input className="sys-input" name="fat" type="number" step="0.1" /></Field>
          <button className="sys-btn" type="submit">Save measurements</button>
        </form>
        {(data?.measurements ?? []).slice(0, 6).map((row) => (
          <p key={String(row.id)}>{String(row.local_date).slice(0, 10)} · {String(row.weight_kg ?? "—")} kg · waist {String(row.waist_cm ?? "—")}</p>
        ))}
      </Panel>
      <Panel title="Progress photos">
        <form className="stack" onSubmit={photo}>
          <input className="sys-input" type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
          <input className="sys-input" name="caption" placeholder="Caption" />
          <button className="sys-btn" type="submit">Upload</button>
        </form>
        <div className="row">
          {(data?.photos ?? []).map((item) => (
            <figure key={item.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${item.id}`} alt={item.caption || "Progress"} width={120} height={120} style={{ objectFit: "cover" }} />
              <figcaption className="sys-muted">{item.caption}</figcaption>
            </figure>
          ))}
        </div>
      </Panel>
      <Panel title="Personal records">
        {(data?.prs ?? []).map((row) => <p key={row.name}>{row.name}: {row.best_kg} kg × {row.best_reps}</p>)}
        <h3 className="sys-kicker">Recent sets</h3>
        {(data?.sets ?? []).slice(0, 12).map((row, index) => (
          <p key={`${row.name}-${index}`}>{String(row.local_date).slice(0, 10)} · {row.name} · {row.weight_kg} kg × {row.reps}</p>
        ))}
      </Panel>
    </div>
  );
}
