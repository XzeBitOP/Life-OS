import { query } from "./db";

export type AppSettings = {
  monthlyCapPaise: number;
  rolloverEnabled: boolean;
  gymTargetPerWeek: number;
  studyTargetMinutes: number;
  contentTargetPerWeek: number;
  sadhanaTargetMinutes: number;
  sadhanaMinimumMinutes: number;
  smokingBaseline: number;
  smokingQuitDate: string;
  weddingDate: string;
  energyQuitDate: string;
  fitnessDeadline: string;
  cigarettePricePaise: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  notificationIntensity: "low" | "normal" | "high";
  notificationPaused: boolean;
  notificationLevel: "all" | "important" | "off";
  emergencyMode: boolean;
  snoozeLimit: number;
  primaryModel: string;
  fallbackModel: string;
  aiTimeoutMs: number;
  aiPreference: string;
  soundMuted: boolean;
  soundVolume: number;
  gymWeekdays: number[];
  nrtStage: number;
  dailyQuestDeadline: string;
  dailyQuestMorning: string;
  dailyQuestReminderMinutes: number;
  recoveryQuest: string;
  restDayLimitPerMonth: number;
  dailyQuestItems: Array<{ slug: string; label: string; commitmentSlug: string }>;
  cravingXp: number;
  smokingDailyTarget: number;
  energyDailyTarget: number;
  stepsTarget: number;
  cardioMinutesTarget: number;
  sleepTargetMinutes: number | null;
  savingsRatePercent: number;
  trainingSplit: Array<{ key: string; label: string; groups: string[] }>;
  autoAccept: Record<string, boolean>;
  dailyQuestStrict: boolean;
  smokingTargetSeeded?: boolean;
  weeklySchedule?: import("./schedule").DayPlan[];
  postNightSleepStart: string;
  postNightSleepEnd: string;
  postNightSleepDays: number[];
};

export const DEFAULT_SETTINGS: AppSettings = {
  monthlyCapPaise: 2_000_000,
  rolloverEnabled: true,
  gymTargetPerWeek: 5,
  studyTargetMinutes: 45,
  contentTargetPerWeek: 5,
  sadhanaTargetMinutes: 20,
  sadhanaMinimumMinutes: 15,
  smokingBaseline: 20,
  smokingQuitDate: "2027-01-23",
  weddingDate: "2027-02-02",
  energyQuitDate: "2026-12-27",
  fitnessDeadline: "2027-06-30",
  cigarettePricePaise: 1800,
  quietHoursStart: "23:30",
  quietHoursEnd: "06:00",
  notificationIntensity: "normal",
  notificationPaused: false,
  notificationLevel: "all",
  emergencyMode: false,
  snoozeLimit: 2,
  primaryModel: "google/gemma-4-31b-it:free",
  fallbackModel: "nvidia/nemotron-3.5-super-vl:free",
  aiTimeoutMs: 25000,
  aiPreference: "Direct, specific, no empty praise. Adapt to hospital shifts.",
  soundMuted: false,
  soundVolume: 0.7,
  gymWeekdays: [1, 2, 3, 4, 5],
  nrtStage: 1,
  dailyQuestDeadline: "23:00",
  dailyQuestMorning: "07:30",
  dailyQuestReminderMinutes: 60,
  recoveryQuest: "Complete a 20-minute rescue workout or a 25-minute study block.",
  restDayLimitPerMonth: 4,
  dailyQuestItems: [
    { slug: "sadhana", label: "Sadhana", commitmentSlug: "sadhana" },
    { slug: "study", label: "Quality study", commitmentSlug: "study" },
    { slug: "smoke", label: "Cigarettes at or under target", commitmentSlug: "smoke_check" },
    { slug: "energy", label: "Energy drink check-in", commitmentSlug: "energy_check" },
  ],
  cravingXp: 15,
  smokingDailyTarget: 20,
  energyDailyTarget: 1,
  stepsTarget: 6000,
  cardioMinutesTarget: 20,
  sleepTargetMinutes: null,
  savingsRatePercent: 20,
  trainingSplit: [
    { key: "a", label: "Chest + Triceps", groups: ["Chest", "Triceps"] },
    { key: "b", label: "Back + Biceps", groups: ["Back", "Biceps"] },
    { key: "c", label: "Legs + Shoulders", groups: ["Quadriceps", "Hamstrings", "Glutes", "Calves", "Core", "Shoulders"] },
  ],
  autoAccept: {
    fitness: false,
    study: false,
    content: false,
    social: false,
    smoking: false,
    energy: false,
    cardio: false,
    sleep: false,
    savings: false,
    daily_quest: false,
  },
  dailyQuestStrict: false,
  postNightSleepStart: "13:00",
  postNightSleepEnd: "18:00",
  postNightSleepDays: [1, 2],
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await query<{ value: AppSettings }>("select value from settings where key = 'app'");
  const stored = rows[0]?.value ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    autoAccept: { ...DEFAULT_SETTINGS.autoAccept, ...(stored.autoAccept ?? {}) },
    trainingSplit: stored.trainingSplit?.length ? stored.trainingSplit : DEFAULT_SETTINGS.trainingSplit,
    weeklySchedule: stored.weeklySchedule?.length === 7 ? stored.weeklySchedule : undefined,
    postNightSleepStart: stored.postNightSleepStart || DEFAULT_SETTINGS.postNightSleepStart,
    postNightSleepEnd: stored.postNightSleepEnd || DEFAULT_SETTINGS.postNightSleepEnd,
    postNightSleepDays: stored.postNightSleepDays?.length ? stored.postNightSleepDays : DEFAULT_SETTINGS.postNightSleepDays,
  };
}

export async function saveSettings(patch: Partial<AppSettings>) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await query(
    `insert into settings (key, value, updated_at) values ('app', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(next)],
  );
  return next;
}

export async function getProfile() {
  const rows = await query<{
    name: string;
    display_name: string;
    job: string;
    timezone: string;
    onboarded: boolean;
  }>("select name, display_name, job, timezone, onboarded from profile where id = 1");
  return (
    rows[0] ?? {
      name: "Kenil",
      display_name: "Dr. Kenil Shah",
      job: "ICU Physician",
      timezone: "Asia/Kolkata",
      onboarded: false,
    }
  );
}
