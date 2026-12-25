import { query } from "./db";
import { getProfile, getSettings, saveSettings, type AppSettings } from "./settings";
import { addDays, localDate, weekdayIndex, zonedParts } from "./time";

export type ScheduleBlock = {
  start: string;
  end: string;
  kind: "hospital" | "gym" | "home" | "free" | "rounds" | "sleep" | "tube" | "busy";
  label: string;
};

export type DayPlan = {
  weekday: number;
  name: string;
  summary: string;
  blocks: ScheduleBlock[];
  gymStart: string | null;
  gymEnd: string | null;
  gymOptional: boolean;
  gymShort: boolean;
  tubeStart: string | null;
  tubeMinutes: number;
  tubeLocation: "hospital" | "home" | null;
  questOpen: string;
  questDeadline: string;
  sleepStart: string | null;
  sleepEnd: string | null;
};

export type DayOverride = {
  local_date: string;
  note: string;
  quest_deadline: string | null;
  gym_start: string | null;
  gym_end: string | null;
  gym_cancelled: boolean;
  swapped_to_tube: boolean;
};

const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const QUEST_OPEN = "06:15";
const QUEST_DEADLINE = "23:00";

function sleepMorning(): ScheduleBlock {
  return { start: "00:00", end: "06:00", kind: "sleep", label: "Night sleep until about 06:00" };
}

function sleepNight(): ScheduleBlock {
  return { start: "23:30", end: "24:00", kind: "sleep", label: "Night sleep from about 23:30" };
}

function tubeBlock(): ScheduleBlock {
  return { start: "06:00", end: "06:40", kind: "tube", label: "Tube and mat workout after waking, before the shift ends" };
}

export const DEFAULT_WEEKLY_SCHEDULE: DayPlan[] = [
  {
    weekday: 0,
    name: "Sunday",
    summary: "Hospital until 08:00, free 08:00–14:00, then hospital 14:00 Sunday to 11:00 Monday. Hospital time is usable for study, reading, and content.",
    blocks: [
      sleepMorning(),
      tubeBlock(),
      { start: "06:40", end: "08:00", kind: "hospital", label: "Hospital until 08:00, free for study, reading, or content" },
      { start: "08:00", end: "14:00", kind: "free", label: "Free 08:00–14:00" },
      { start: "14:00", end: "23:30", kind: "hospital", label: "Hospital 14:00 Sunday to 11:00 Monday, usable for quests" },
      sleepNight(),
    ],
    gymStart: null,
    gymEnd: null,
    gymOptional: false,
    gymShort: false,
    tubeStart: "06:00",
    tubeMinutes: 40,
    tubeLocation: "hospital",
    questOpen: QUEST_OPEN,
    questDeadline: QUEST_DEADLINE,
    sleepStart: "23:30",
    sleepEnd: "06:00",
  },
  mondayLike(1, "Monday", "11:00"),
  mondayLike(2, "Tuesday", "11:00"),
  midweek(3, "Wednesday"),
  midweek(4, "Thursday"),
  midweek(5, "Friday"),
  {
    weekday: 6,
    name: "Saturday",
    summary: "Shift ends 11:00. Short optional gym, then hospital from 14:00 until 08:00 Sunday. Hospital time stays usable.",
    blocks: [
      sleepMorning(),
      tubeBlock(),
      { start: "06:40", end: "11:00", kind: "hospital", label: "Night shift until 11:00, usable after waking" },
      { start: "11:00", end: "11:15", kind: "home", label: "After the shift" },
      { start: "11:15", end: "12:15", kind: "gym", label: "Short optional gym window" },
      { start: "12:15", end: "14:00", kind: "free", label: "Free until hospital at 14:00" },
      { start: "14:00", end: "23:30", kind: "hospital", label: "Hospital Saturday 14:00 to Sunday 08:00, usable for quests" },
      sleepNight(),
    ],
    gymStart: "11:15",
    gymEnd: "12:15",
    gymOptional: true,
    gymShort: true,
    tubeStart: "06:00",
    tubeMinutes: 35,
    tubeLocation: "hospital",
    questOpen: QUEST_OPEN,
    questDeadline: QUEST_DEADLINE,
    sleepStart: "23:30",
    sleepEnd: "06:00",
  },
];

function mondayLike(weekday: number, name: string, freeFrom: string): DayPlan {
  return {
    weekday,
    name,
    summary: `Gym ${freeFrom}–12:30, then home. Night shift 20:00 to 11:00 next day. Shift time is usable.`,
    blocks: [
      sleepMorning(),
      tubeBlock(),
      { start: "06:40", end: "11:00", kind: "hospital", label: "Night shift until 11:00, usable after waking" },
      { start: freeFrom, end: "12:30", kind: "gym", label: `Gym ${freeFrom}–12:30` },
      { start: "12:30", end: "20:00", kind: "home", label: "Home" },
      { start: "20:00", end: "23:30", kind: "hospital", label: "Night shift from 20:00, usable for quests" },
      sleepNight(),
    ],
    gymStart: freeFrom,
    gymEnd: "12:30",
    gymOptional: false,
    gymShort: false,
    tubeStart: "06:00",
    tubeMinutes: 35,
    tubeLocation: "hospital",
    questOpen: QUEST_OPEN,
    questDeadline: QUEST_DEADLINE,
    sleepStart: "23:30",
    sleepEnd: "06:00",
  };
}

function midweek(weekday: number, name: string): DayPlan {
  return {
    weekday,
    name,
    summary: "Gym 11:30–12:30. Rounds from 14:00. Free about 15:00–20:00. Night shift 20:00 to 11:00 next day, usable for quests.",
    blocks: [
      sleepMorning(),
      tubeBlock(),
      { start: "06:40", end: "11:00", kind: "hospital", label: "Night shift until 11:00, usable after waking" },
      { start: "11:00", end: "11:30", kind: "home", label: "After the shift" },
      { start: "11:30", end: "12:30", kind: "gym", label: "Gym 11:30–12:30" },
      { start: "12:30", end: "14:00", kind: "home", label: "Home" },
      { start: "14:00", end: "15:00", kind: "rounds", label: "Ward rounds" },
      { start: "15:00", end: "20:00", kind: "free", label: "Free about 15:00–20:00" },
      { start: "20:00", end: "23:30", kind: "hospital", label: "Night shift from 20:00, usable for quests" },
      sleepNight(),
    ],
    gymStart: "11:30",
    gymEnd: "12:30",
    gymOptional: false,
    gymShort: false,
    tubeStart: "06:00",
    tubeMinutes: 35,
    tubeLocation: "hospital",
    questOpen: QUEST_OPEN,
    questDeadline: QUEST_DEADLINE,
    sleepStart: "23:30",
    sleepEnd: "06:00",
  };
}

export function weeklySchedule(settings: AppSettings): DayPlan[] {
  const stored = settings.weeklySchedule;
  if (!stored || stored.length !== 7) return DEFAULT_WEEKLY_SCHEDULE;
  return stored;
}

export function minutesOf(hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

export function blockAt(day: DayPlan, hhmm: string) {
  const now = minutesOf(hhmm);
  return day.blocks.find((block) => now >= minutesOf(block.start) && now < minutesOf(block.end === "24:00" ? "24:00" : block.end)) ?? null;
}

export function isCriticalTitle(title: string) {
  return /sos|craving|critical/i.test(title);
}

export function canNotifyAt(day: DayPlan, hhmm: string, critical = false) {
  if (critical) return true;
  const block = blockAt(day, hhmm);
  if (!block) return false;
  if (day.sleepStart && day.sleepEnd && minutesOf(hhmm) >= minutesOf(day.sleepStart) && minutesOf(hhmm) < minutesOf(day.sleepEnd)) {
    return false;
  }
  return block.kind === "free" || block.kind === "home" || block.kind === "gym" || block.kind === "hospital" || block.kind === "tube";
}

export function nextNotifyTime(day: DayPlan, hhmm: string) {
  if (canNotifyAt(day, hhmm)) return hhmm;
  const start = minutesOf(hhmm);
  for (let minute = start; minute < 24 * 60; minute += 5) {
    const candidate = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    if (canNotifyAt(day, candidate)) return candidate;
  }
  return null;
}

export function applyOverride(day: DayPlan, override: DayOverride | null): DayPlan {
  if (!override) return day;
  const next = { ...day, blocks: day.blocks.map((block) => ({ ...block })) };
  if (override.quest_deadline) next.questDeadline = override.quest_deadline;
  if (override.gym_start) next.gymStart = override.gym_start;
  if (override.gym_end) next.gymEnd = override.gym_end;
  if (override.gym_cancelled) {
    next.gymStart = null;
    next.gymEnd = null;
    next.blocks = next.blocks.map((block) => block.kind === "gym" ? { ...block, kind: "free", label: "Gym cancelled" } : block);
  }
  if (override.note) next.summary = `${day.summary} Override: ${override.note}`;
  return next;
}

export async function ensureScheduleCatalog() {
  const gym = [
    "Barbell",
    "Squat rack",
    "Bench",
    "Dumbbells",
    "Cable machine",
    "Lat pulldown",
    "Leg press",
    "Leg curl machine",
    "Pull-up bar",
    "Yoga mat",
  ];
  for (const name of gym) {
    await query(
      `insert into equipment (name, location, confirmed, notes)
       values ($1, 'gym', false, 'to be confirmed')
       on conflict (name, location) do nothing`,
      [name],
    );
  }
  for (const location of ["home", "hospital"]) {
    for (const name of ["Resistance tube", "Yoga mat"]) {
      await query(
        `insert into equipment (name, location, confirmed, notes)
         values ($1, $2, true, 'Home and hospital kit')
         on conflict (name, location) do nothing`,
        [name, location],
      );
    }
  }

  const tube: Array<[string, string]> = [
    ["Tube chest press", "Chest"],
    ["Tube row", "Back"],
    ["Tube squat", "Quadriceps"],
    ["Tube Romanian deadlift", "Hamstrings"],
    ["Tube curl", "Biceps"],
    ["Tube pushdown", "Triceps"],
    ["Tube lateral raise", "Shoulders"],
    ["Push-up", "Chest"],
    ["Glute bridge", "Glutes"],
    ["Dead bug", "Core"],
  ];
  for (const [name, category] of tube) {
    await query(
      `insert into exercises (name, category, equipment, locations)
       values ($1,$2,$3,$4)
       on conflict (name, category) do nothing`,
      [name, category, name.startsWith("Tube") ? ["Resistance tube"] : ["Yoga mat"], ["home", "hospital"]],
    );
  }

  const gymMap: Record<string, string[]> = {
    "Barbell bench press": ["Barbell", "Bench"],
    "Incline dumbbell press": ["Dumbbells", "Bench"],
    "Cable fly": ["Cable machine"],
    "Barbell row": ["Barbell"],
    "Lat pulldown": ["Lat pulldown"],
    "Seated cable row": ["Cable machine"],
    "Overhead press": ["Barbell"],
    "Lateral raise": ["Dumbbells"],
    "Face pull": ["Cable machine"],
    "Barbell curl": ["Barbell"],
    "Hammer curl": ["Dumbbells"],
    "Cable pushdown": ["Cable machine"],
    "Overhead triceps extension": ["Dumbbells"],
    "Back squat": ["Barbell", "Squat rack"],
    "Leg press": ["Leg press"],
    "Romanian deadlift": ["Barbell"],
    "Lying leg curl": ["Leg curl machine"],
    "Hip thrust": ["Barbell", "Bench"],
    "Walking lunge": ["Dumbbells"],
    "Standing calf raise": ["Dumbbells"],
    "Hanging knee raise": ["Pull-up bar"],
    "Cable crunch": ["Cable machine"],
    Plank: ["Yoga mat"],
  };
  for (const [name, equipment] of Object.entries(gymMap)) {
    const locations = name === "Plank" ? ["gym", "home", "hospital"] : ["gym"];
    await query("update exercises set equipment = $2, locations = $3 where name = $1", [name, equipment, locations]);
  }
}

export async function overrideFor(date: string) {
  const rows = await query<DayOverride>("select * from schedule_overrides where local_date = $1", [date]);
  return rows[0] ?? null;
}

export async function resolvedDay(date: string, timeZone: string) {
  const settings = await getSettings();
  const weekday = weekdayIndex(date, timeZone);
  const base = weeklySchedule(settings).find((day) => day.weekday === weekday) ?? DEFAULT_WEEKLY_SCHEDULE[weekday];
  const day = { ...base, blocks: base.blocks.map((block) => ({ ...block })) };
  day.questDeadline = settings.dailyQuestDeadline && settings.dailyQuestDeadline !== "23:59" ? settings.dailyQuestDeadline : day.questDeadline || "23:00";
  day.sleepStart = settings.quietHoursStart || "23:30";
  day.sleepEnd = settings.quietHoursEnd || "06:00";
  return applyOverride(day, await overrideFor(date));
}

export async function scheduleView() {
  await ensureScheduleCatalog();
  const profile = await getProfile();
  const settings = await getSettings();
  const today = localDate(profile.timezone);
  const weekStartDate = (() => {
    const idx = weekdayIndex(today, profile.timezone);
    return addDays(today, idx === 0 ? -6 : 1 - idx);
  })();
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(weekStartDate, i);
    const plan = await resolvedDay(date, profile.timezone);
    const override = await overrideFor(date);
    days.push({ date, ...plan, override });
  }
  const now = zonedParts(new Date(), profile.timezone);
  const todayPlan = await resolvedDay(today, profile.timezone);
  const hhmm = `${String(now.hour).padStart(2, "0")}:${String(now.minute).padStart(2, "0")}`;
  const equipment = await query("select * from equipment order by location, name");
  return {
    today,
    now: hhmm,
    current: blockAt(todayPlan, hhmm),
    canNotify: canNotifyAt(todayPlan, hhmm) && !(hhmm >= (settings.quietHoursStart || "23:30") || hhmm < (settings.quietHoursEnd || "06:00")),
    days,
    template: weeklySchedule(settings),
    equipment,
    sleep: {
      start: settings.quietHoursStart || "23:30",
      end: settings.quietHoursEnd || "06:00",
      days: [0, 1, 2, 3, 4, 5, 6],
    },
    names: NAMES,
  };
}

export async function saveOverride(input: {
  localDate: string;
  note?: string;
  questDeadline?: string;
  gymStart?: string;
  gymEnd?: string;
  gymCancelled?: boolean;
  swappedToTube?: boolean;
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    throw Object.assign(new Error("Use a date."), { status: 400 });
  }
  await query(
    `insert into schedule_overrides (local_date, note, quest_deadline, gym_start, gym_end, gym_cancelled, swapped_to_tube, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7, now())
     on conflict (local_date) do update set
       note = excluded.note,
       quest_deadline = excluded.quest_deadline,
       gym_start = excluded.gym_start,
       gym_end = excluded.gym_end,
       gym_cancelled = excluded.gym_cancelled,
       swapped_to_tube = excluded.swapped_to_tube,
       updated_at = now()`,
    [
      input.localDate,
      input.note || "",
      input.questDeadline || null,
      input.gymStart || null,
      input.gymEnd || null,
      Boolean(input.gymCancelled),
      Boolean(input.swappedToTube),
    ],
  );
  return scheduleView();
}

export async function swapGymToTube(date?: string) {
  const profile = await getProfile();
  const local = date || localDate(profile.timezone);
  const current = await overrideFor(local);
  await saveOverride({
    localDate: local,
    note: current?.note || "Gym missed. Swapped to the tube workout.",
    questDeadline: current?.quest_deadline || undefined,
    gymStart: current?.gym_start || undefined,
    gymEnd: current?.gym_end || undefined,
    gymCancelled: true,
    swappedToTube: true,
  });
  return { ok: true, date: local };
}

export async function saveEquipment(items: Array<{ id?: string; name: string; location: string; confirmed?: boolean; notes?: string }>) {
  for (const item of items) {
    if (!item.name?.trim()) continue;
    if (item.id) {
      await query(
        "update equipment set name=$2, location=$3, confirmed=$4, notes=$5 where id=$1",
        [item.id, item.name.trim(), item.location, Boolean(item.confirmed), item.notes || ""],
      );
    } else {
      await query(
        `insert into equipment (name, location, confirmed, notes) values ($1,$2,$3,$4)
         on conflict (name, location) do update set confirmed = excluded.confirmed, notes = excluded.notes`,
        [item.name.trim(), item.location, Boolean(item.confirmed), item.notes || ""],
      );
    }
  }
  return scheduleView();
}

export async function saveWeeklyTemplate(days: DayPlan[]) {
  if (!Array.isArray(days) || days.length !== 7) {
    throw Object.assign(new Error("The weekly template needs seven days."), { status: 400 });
  }
  await saveSettings({ weeklySchedule: days });
  return scheduleView();
}

export async function availableEquipment(location: string) {
  await ensureScheduleCatalog();
  const rows = await query<{ name: string }>("select name from equipment where location = $1", [location]);
  return new Set(rows.map((row) => row.name));
}

export function equipmentFits(required: string[] | null, available: Set<string>) {
  const needed = required ?? [];
  if (needed.length === 0) return true;
  return needed.every((name) => available.has(name));
}

export async function questDeadlineFor(date: string, timeZone: string) {
  const day = await resolvedDay(date, timeZone);
  return day.questDeadline;
}

export function sleepContext() {
  return "Usual sleep is about 23:30 to 06:00. Log what actually happened. A shift itself is not treated as fatigue.";
}

