import { completeJson, SYSTEM_PROMPT } from "./ai";
import { query } from "./db";
import { nextLift } from "./rules";
import { getProfile, getSettings, saveSettings } from "./settings";
import { addDays, localDate, weekStart, weekdayIndex } from "./time";
import { z } from "zod";

const AREAS = ["fitness", "study", "content", "social", "smoking", "energy", "cardio", "sleep", "savings", "daily_quest"] as const;

type Suggestion = {
  area: string;
  subject: string;
  action: "raise" | "hold" | "deload";
  current_value: string;
  proposed_value: string;
  reason: string;
  payload: Record<string, unknown>;
};

export async function ensureTargets() {
  const exercises = await query<{ id: string; name: string; category: string }>("select id, name, category from exercises");
  const defaults: Record<string, [number, number, number]> = {
    "Barbell bench press": [3, 8, 40],
    "Incline dumbbell press": [3, 10, 14],
    "Cable fly": [3, 12, 10],
    "Cable pushdown": [3, 10, 20],
    "Overhead triceps extension": [3, 10, 12],
    "Barbell row": [3, 8, 40],
    "Lat pulldown": [3, 10, 35],
    "Seated cable row": [3, 10, 30],
    "Barbell curl": [3, 10, 10],
    "Hammer curl": [3, 10, 10],
    "Back squat": [3, 6, 50],
    "Leg press": [3, 10, 60],
    "Romanian deadlift": [3, 8, 40],
    "Lying leg curl": [3, 10, 25],
    "Hip thrust": [3, 8, 40],
    "Walking lunge": [3, 8, 12],
    "Standing calf raise": [3, 12, 30],
    "Hanging knee raise": [3, 10, 0],
    "Cable crunch": [3, 12, 20],
    Plank: [3, 30, 0],
    "Overhead press": [3, 8, 25],
    "Lateral raise": [3, 12, 6],
    "Face pull": [3, 12, 15],
  };
  for (const exercise of exercises) {
    const preset = defaults[exercise.name] ?? [3, 8, 10];
    await query(
      `insert into exercise_targets (exercise_id, target_sets, target_reps, target_weight_kg)
       values ($1,$2,$3,$4) on conflict (exercise_id) do nothing`,
      [exercise.id, preset[0], preset[1], preset[2]],
    );
  }
}

export async function todaysPlan(dateOverride?: string) {
  const { ensureScheduleCatalog, resolvedDay, overrideFor, availableEquipment, equipmentFits, weeklySchedule } = await import("./schedule");
  await ensureScheduleCatalog();
  await ensureTargets();
  const profile = await getProfile();
  const settings = await getSettings();
  const date = dateOverride || localDate(profile.timezone);
  const weekday = weekdayIndex(date, profile.timezone);
  const day = await resolvedDay(date, profile.timezone);
  const override = await overrideFor(date);
  const gymDays = weeklySchedule(settings).filter((item) => item.gymStart && !item.gymOptional).map((item) => item.weekday);
  const useTube = Boolean(override?.swapped_to_tube) || (!day.gymStart && Boolean(day.tubeStart));
  const location = useTube ? (day.tubeLocation || "home") : "gym";
  const available = await availableEquipment(location);

  if (!useTube && !day.gymStart) {
    return {
      date,
      rest: true,
      label: day.tubeStart ? "No gym slot. Tube session available." : "Rest or recovery",
      location,
      session: "rest",
      window: null,
      exercises: [] as unknown[],
      swapAvailable: Boolean(day.tubeStart),
    };
  }

  if (useTube) {
    const rows = await query<{
      id: string;
      name: string;
      category: string;
      equipment: string[];
      target_sets: number;
      target_reps: number;
      target_weight_kg: string;
    }>(
      `select e.id, e.name, e.category, e.equipment, t.target_sets, t.target_reps, t.target_weight_kg
       from exercises e join exercise_targets t on t.exercise_id = e.id
       where e.locations && $1::text[]
       order by e.category, e.name`,
      [["home", "hospital"]],
    );
    const exercises = rows
      .filter((row) => equipmentFits(row.equipment, available))
      .slice(0, 6)
      .map((row) => ({ ...row, target_sets: Math.min(row.target_sets, 3), target_weight_kg: "0" }));
    return {
      date,
      rest: false,
      label: `Tube workout · ${day.tubeMinutes || 35} min · ${location}`,
      location,
      session: "tube",
      window: day.tubeStart,
      exercises,
      swapAvailable: false,
      note: "Resistance tube and yoga mat only.",
    };
  }

  const index = Math.max(0, gymDays.indexOf(weekday) === -1 ? weekday : gymDays.indexOf(weekday));
  const split = settings.trainingSplit[index % settings.trainingSplit.length];
  const rows = await query<{
    id: string;
    name: string;
    category: string;
    equipment: string[];
    locations: string[];
    target_sets: number;
    target_reps: number;
    target_weight_kg: string;
  }>(
    `select e.id, e.name, e.category, e.equipment, e.locations, t.target_sets, t.target_reps, t.target_weight_kg
     from exercises e join exercise_targets t on t.exercise_id = e.id
     where e.category = any($1::text[])
     order by e.category, e.name`,
    [split.groups],
  );
  let exercises = rows.filter((row) => (row.locations ?? ["gym"]).includes("gym") && equipmentFits(row.equipment, available));
  if (day.gymShort) exercises = exercises.slice(0, 3).map((row) => ({ ...row, target_sets: Math.min(2, row.target_sets) }));
  return {
    date,
    rest: false,
    label: `${split.label}${day.gymShort ? " · short session" : ""}${day.gymOptional ? " · optional" : ""}`,
    groups: split.groups,
    location: "gym",
    session: "gym",
    window: day.gymStart && day.gymEnd ? `${day.gymStart}–${day.gymEnd}` : null,
    exercises,
    swapAvailable: Boolean(day.tubeStart),
    optional: day.gymOptional,
  };
}

export async function exerciseHistory(exerciseId: string) {
  return query(
    `select w.local_date, s.set_index, s.reps, s.weight_kg
     from workout_sets s join workouts w on w.id = s.workout_id
     where s.exercise_id = $1
     order by w.local_date desc, s.set_index asc
     limit 40`,
    [exerciseId],
  );
}

async function ruleSuggestions(week: string): Promise<Suggestion[]> {
  await ensureTargets();
  const settings = await getSettings();
  const end = addDays(week, 6);
  const out: Suggestion[] = [];

  const targets = await query<{
    exercise_id: string;
    name: string;
    target_sets: number;
    target_reps: number;
    target_weight_kg: string;
  }>(
    `select t.exercise_id, e.name, t.target_sets, t.target_reps, t.target_weight_kg
     from exercise_targets t join exercises e on e.id = t.exercise_id`,
  );

  const fatigue = await query<{ avg: string }>(
    "select coalesce(avg(fatigue),0)::text as avg from shifts where local_date between $1 and $2 and fatigue is not null",
    [week, end],
  );
  const highFatigue = Number(fatigue[0]?.avg ?? 0) >= 7;

  for (const target of targets) {
    const sets = await query<{ reps: number; weight_kg: string; local_date: string }>(
      `select s.reps, s.weight_kg, w.local_date
       from workout_sets s join workouts w on w.id = s.workout_id
       where s.exercise_id = $1 and w.local_date between $2 and $3`,
      [target.exercise_id, week, end],
    );
    if (sets.length === 0) continue;
    const days = new Set(sets.map((set) => String(set.local_date).slice(0, 10))).size;
    const weight = Number(target.target_weight_kg);
    const hit = sets.every((set) => Number(set.reps) >= target.target_reps && Number(set.weight_kg) >= weight);
    const missed = sets.some((set) => Number(set.reps) < target.target_reps || Number(set.weight_kg) < weight);
    const mode = highFatigue || missed ? (missed && highFatigue ? "deload" : "hold") : hit && days >= 2 ? "raise" : "hold";
    if (mode === "hold" && !missed && !highFatigue) continue;
    const next = nextLift(weight, target.target_reps, target.target_sets, mode);
    out.push({
      area: "fitness",
      subject: target.name,
      action: mode,
      current_value: `${target.target_sets} x ${target.target_reps} @ ${weight} kg`,
      proposed_value: `${next.sets} x ${next.reps} @ ${next.weightKg} kg`,
      reason:
        mode === "raise"
          ? "Target reps and weight were met across this week's logged sets."
          : mode === "deload"
            ? "Targets were missed and fatigue was high. Reduce the load."
            : "Targets were missed or fatigue was high. Hold the current load.",
      payload: { exerciseId: target.exercise_id, ...next },
    });
  }

  const studyDays = await query<{ count: string }>(
    `select count(distinct local_date)::text as count from study_sessions
     where local_date between $1 and $2 and minutes >= $3`,
    [week, end, settings.studyTargetMinutes],
  );
  if (Number(studyDays[0]?.count ?? 0) >= 5) {
    out.push(step("study", "Study minutes", settings.studyTargetMinutes, settings.studyTargetMinutes + 5, "Study target was met on at least 5 days."));
  } else if (Number(studyDays[0]?.count ?? 0) <= 1) {
    out.push(hold("study", "Study minutes", settings.studyTargetMinutes, "Study target was rarely met. Hold it."));
  }

  const videos = await query<{ count: string }>(
    "select count(*)::text as count from content_items where stage = 'PUBLISHED' and publication_date between $1 and $2",
    [week, end],
  );
  if (Number(videos[0]?.count ?? 0) >= settings.contentTargetPerWeek) {
    out.push(step("content", "Videos per week", settings.contentTargetPerWeek, settings.contentTargetPerWeek + 1, "Weekly publishing target was met."));
  }

  const social = await query<{ count: string }>(
    "select count(*)::text as count from social_missions where status = 'completed' and completed_at::date between $1 and $2",
    [week, end],
  );
  if (Number(social[0]?.count ?? 0) >= 3) {
    out.push(step("social", "Social challenge level", 1, 2, "Several exposure missions were completed. Offer the next level, without turning this into a score chase."));
  }

  const cigs = await query<{ avg: string; days: string }>(
    "select coalesce(avg(cigarettes),0)::text as avg, count(*)::text as days from smoking_logs where local_date between $1 and $2",
    [week, end],
  );
  if (Number(cigs[0]?.days ?? 0) >= 5 && Number(cigs[0]?.avg ?? 99) <= settings.smokingDailyTarget) {
    const next = Math.max(0, settings.smokingDailyTarget - 2);
    if (next !== settings.smokingDailyTarget) {
      out.push(step("smoking", "Daily cigarette target", settings.smokingDailyTarget, next, "Logged intake stayed at or under the current daily target."));
    }
  }

  const drinkDays = await query<{ days: string }>(
    `select count(distinct local_date)::text as days from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where c.slug = 'energy_check' and l.local_date between $1 and $2 and l.status in ('completed','partially_completed')`,
    [week, end],
  );
  const drinks = await query<{ count: string }>(
    "select count(*)::text as count from caffeine_logs where kind = 'energy_drink' and local_date between $1 and $2",
    [week, end],
  );
  if (Number(drinkDays[0]?.days ?? 0) >= 5 && Number(drinks[0]?.count ?? 0) <= settings.energyDailyTarget * 7 && settings.energyDailyTarget > 0) {
    out.push(step("energy", "Energy drinks per day", settings.energyDailyTarget, Math.max(0, settings.energyDailyTarget - 1), "Energy-drink check-ins stayed within the current target."));
  }

  const cardio = await query<{ steps: string; minutes: string; days: string }>(
    `select coalesce(avg(steps),0)::text as steps, coalesce(avg(minutes),0)::text as minutes, count(*)::text as days
     from cardio_logs where local_date between $1 and $2`,
    [week, end],
  );
  if (Number(cardio[0]?.days ?? 0) >= 4 && Number(cardio[0]?.steps ?? 0) >= settings.stepsTarget) {
    out.push(step("cardio", "Daily steps", settings.stepsTarget, settings.stepsTarget + 500, "Step target was met on the logged days."));
  }

  if (settings.sleepTargetMinutes) {
    const sleep = await query<{ avg: string; days: string }>(
      "select coalesce(avg(sleep_minutes),0)::text as avg, count(*)::text as days from shifts where local_date between $1 and $2 and sleep_minutes is not null",
      [week, end],
    );
    if (Number(sleep[0]?.days ?? 0) >= 4 && Number(sleep[0]?.avg ?? 0) >= settings.sleepTargetMinutes) {
      out.push(step("sleep", "Optional sleep target", settings.sleepTargetMinutes, settings.sleepTargetMinutes + 15, "The optional sleep target you set was met. No bedtime is imposed."));
    }
  }

  const balanceEarn = await query<{ earned: string; spent: string }>(
    `select
       coalesce(sum(amount_paise) filter (where kind = 'earn'),0)::text as earned,
       coalesce(sum(amount_paise) filter (where kind = 'spend'),0)::text as spent
     from ledger where local_date between $1 and $2`,
    [week, end],
  );
  const earned = Number(balanceEarn[0]?.earned ?? 0);
  const spent = Number(balanceEarn[0]?.spent ?? 0);
  if (earned > 0 && spent <= earned * (1 - settings.savingsRatePercent / 100)) {
    out.push(step("savings", "Savings rate", settings.savingsRatePercent, Math.min(60, settings.savingsRatePercent + 5), "Spending stayed inside the current savings discipline."));
  }

  const quests = await query<{ done: string; total: string }>(
    `select
       count(*) filter (where status in ('complete','recovered','rest'))::text as done,
       count(*)::text as total
     from daily_quest_days where local_date between $1 and $2`,
    [week, end],
  );
  if (Number(quests[0]?.total ?? 0) >= 5 && Number(quests[0]?.done ?? 0) >= 5) {
    if (!settings.dailyQuestStrict) {
      out.push({
        area: "daily_quest",
        subject: "Daily quest standard",
        action: "raise",
        current_value: "logged completion",
        proposed_value: "full study target required",
        reason: "Daily quests were closed on most days. The study item will require the full study target. Sadhana stays as you set it.",
        payload: { strict: true },
      });
    } else if (!settings.dailyQuestItems.some((item) => item.commitmentSlug === "vocal")) {
      out.push({
        area: "daily_quest",
        subject: "Daily quest items",
        action: "raise",
        current_value: settings.dailyQuestItems.map((item) => item.label).join(", "),
        proposed_value: "add Vocal practice",
        reason: "The stricter daily quest was met. Add vocal practice. Sadhana is unchanged.",
        payload: { addVocal: true },
      });
    }
  }

  return out.filter((item) => item.area !== "sadhana" && !/sadhana/i.test(item.subject));
}

function step(area: string, subject: string, current: number | string, proposed: number | string, reason: string): Suggestion {
  return {
    area,
    subject,
    action: "raise",
    current_value: String(current),
    proposed_value: String(proposed),
    reason,
    payload: { proposed },
  };
}

function hold(area: string, subject: string, current: number | string, reason: string): Suggestion {
  return {
    area,
    subject,
    action: "hold",
    current_value: String(current),
    proposed_value: String(current),
    reason,
    payload: { proposed: current },
  };
}

const aiSchema = z.object({
  suggestions: z.array(
    z.object({
      area: z.string(),
      subject: z.string(),
      action: z.enum(["raise", "hold", "deload"]),
      current_value: z.string(),
      proposed_value: z.string(),
      reason: z.string(),
    }),
  ),
});

export async function generateProgression(week?: string) {
  const profile = await getProfile();
  const start = week ?? weekStart(localDate(profile.timezone), profile.timezone);
  const existing = await query("select id from progression_suggestions where week_start = $1 limit 1", [start]);
  if (existing.length > 0) return listProgression(start);

  const rules = await ruleSuggestions(start);
  const ai = await completeJson({
    purpose: "progression",
    schema: aiSchema,
    local: { suggestions: rules.map(({ payload: _payload, ...rest }) => rest) },
    messages: [
      {
        role: "system",
        content: `${SYSTEM_PROMPT}\nReturn JSON {suggestions:[...]}. You may rewrite reasons and choose raise, hold, or deload. Never suggest any change to Sadhana. Do not invent logged performance. Sensible dumbbell steps are 1 to 2.5 kg.`,
      },
      { role: "user", content: JSON.stringify(rules) },
    ],
  });

  const merged = rules.map((rule) => {
    const match = ai.data.suggestions.find((item) => item.area === rule.area && item.subject === rule.subject);
    if (!match || match.area === "sadhana" || /sadhana/i.test(match.subject)) return rule;
    const action = match.action === "raise" || match.action === "hold" || match.action === "deload" ? match.action : rule.action;
    return { ...rule, action: rule.area === "fitness" ? rule.action : action, reason: match.reason || rule.reason };
  });

  const settings = await getSettings();
  for (const item of merged) {
    if (!AREAS.includes(item.area as (typeof AREAS)[number])) continue;
    const rows = await query<{ id: string }>(
      `insert into progression_suggestions (week_start, area, subject, action, current_value, proposed_value, reason, payload)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) returning id`,
      [start, item.area, item.subject, item.action, item.current_value, item.proposed_value, item.reason, JSON.stringify(item.payload)],
    );
    if (settings.autoAccept?.[item.area]) {
      await decideProgression(rows[0].id, true);
    }
  }
  const pending = await pendingProgression();
  if (pending.length > 0) {
    const profile = await getProfile();
    await query(
      `insert into notifications (local_date, level, title, body, scheduled_for, sent_at)
       values ($1, 2, 'LEVEL UP', $2, now(), now())`,
      [localDate(profile.timezone), `${pending.length} quest target${pending.length === 1 ? "" : "s"} can rise. Accept or leave them.`],
    );
  }
  return listProgression(start);
}

export async function listProgression(week?: string) {
  const profile = await getProfile();
  const start = week ?? weekStart(localDate(profile.timezone), profile.timezone);
  const suggestions = await query("select * from progression_suggestions where week_start = $1 order by area, subject", [start]);
  const history = await query("select * from progression_history order by created_at desc limit 40");
  return { weekStart: start, suggestions, history };
}

export async function pendingProgression() {
  return query(
    `select id, area, subject, action, current_value, proposed_value, reason
     from progression_suggestions where status = 'pending' order by created_at asc limit 8`,
  );
}

export async function decideProgression(id: string, accept: boolean) {
  const rows = await query<{
    id: string;
    area: string;
    subject: string;
    action: string;
    current_value: string;
    proposed_value: string;
    payload: Record<string, unknown>;
    status: string;
  }>("select * from progression_suggestions where id = $1", [id]);
  const item = rows[0];
  if (!item) throw Object.assign(new Error("Suggestion not found."), { status: 404 });
  if (item.status !== "pending") return listProgression();
  if (item.area === "sadhana") throw Object.assign(new Error("Sadhana is never auto-escalated."), { status: 400 });
  const payload = typeof item.payload === "string" ? JSON.parse(item.payload) as Record<string, unknown> : item.payload;

  if (accept) await applySuggestion({ ...item, payload });
  await query("update progression_suggestions set status = $2, decided_at = now() where id = $1", [
    id,
    accept ? "accepted" : "declined",
  ]);
  await query(
    `insert into progression_history (suggestion_id, area, subject, previous_value, new_value, accepted)
     values ($1,$2,$3,$4,$5,$6)`,
    [id, item.area, item.subject, item.current_value, accept ? item.proposed_value : item.current_value, accept],
  );
  return listProgression();
}

async function applySuggestion(item: {
  area: string;
  action: string;
  proposed_value: string;
  payload: Record<string, unknown>;
}) {
  const settings = await getSettings();
  if (item.area === "fitness" && item.payload.exerciseId) {
    await query(
      `update exercise_targets set target_sets = $2, target_reps = $3, target_weight_kg = $4, updated_at = now()
       where exercise_id = $1`,
      [item.payload.exerciseId, Number(item.payload.sets), Number(item.payload.reps), Number(item.payload.weightKg)],
    );
    return;
  }
  if (item.action === "hold") return;
  const proposed = item.proposed_value;
  if (item.area === "study") await saveSettings({ studyTargetMinutes: Number(proposed) });
  if (item.area === "content") await saveSettings({ contentTargetPerWeek: Number(proposed) });
  if (item.area === "smoking") await saveSettings({ smokingDailyTarget: Number(proposed) });
  if (item.area === "energy") await saveSettings({ energyDailyTarget: Number(proposed) });
  if (item.area === "cardio") await saveSettings({ stepsTarget: Number(proposed) });
  if (item.area === "sleep" && settings.sleepTargetMinutes) await saveSettings({ sleepTargetMinutes: Number(proposed) });
  if (item.area === "savings") await saveSettings({ savingsRatePercent: Number(proposed) });
  if (item.area === "social") {
    await query(
      `insert into social_missions (title, detail, level) values ($1,$2,2)`,
      ["Longer conversation", "Keep a conversation going for five minutes without forcing it."],
    );
  }
  if (item.area === "daily_quest" && item.payload.strict) {
    await saveSettings({ dailyQuestStrict: true });
  }
  if (item.area === "daily_quest" && item.payload.addVocal) {
    await saveSettings({
      dailyQuestItems: [
        ...settings.dailyQuestItems,
        { slug: "vocal", label: "Vocal practice", commitmentSlug: "vocal" },
      ],
    });
  }
}

export async function saveCardio(input: { steps?: number; minutes?: number; notes?: string; localDate?: string }) {
  const profile = await getProfile();
  const date = input.localDate && /^\d{4}-\d{2}-\d{2}$/.test(input.localDate) ? input.localDate : localDate(profile.timezone);
  await query(
    "insert into cardio_logs (local_date, steps, minutes, notes) values ($1,$2,$3,$4)",
    [date, input.steps ?? null, input.minutes ?? null, input.notes || ""],
  );
  return { ok: true };
}

export async function saveSplit(split: Array<{ key: string; label: string; groups: string[] }>) {
  if (!Array.isArray(split) || split.length === 0) {
    throw Object.assign(new Error("Add at least one training day."), { status: 400 });
  }
  for (const day of split) {
    if (!day.label?.trim() || !Array.isArray(day.groups) || day.groups.length === 0) {
      throw Object.assign(new Error("Each training day needs a label and muscle groups."), { status: 400 });
    }
  }
  await saveSettings({ trainingSplit: split });
  return todaysPlan();
}
