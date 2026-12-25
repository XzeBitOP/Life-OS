import { queryRaw as query } from "./db";
import { DEFAULT_SETTINGS } from "./settings";

const EXERCISES: Array<[string, string]> = [
  ["Barbell bench press", "Chest"],
  ["Incline dumbbell press", "Chest"],
  ["Cable fly", "Chest"],
  ["Barbell row", "Back"],
  ["Lat pulldown", "Back"],
  ["Seated cable row", "Back"],
  ["Overhead press", "Shoulders"],
  ["Lateral raise", "Shoulders"],
  ["Face pull", "Shoulders"],
  ["Barbell curl", "Biceps"],
  ["Hammer curl", "Biceps"],
  ["Cable pushdown", "Triceps"],
  ["Overhead triceps extension", "Triceps"],
  ["Back squat", "Quadriceps"],
  ["Leg press", "Quadriceps"],
  ["Romanian deadlift", "Hamstrings"],
  ["Lying leg curl", "Hamstrings"],
  ["Hip thrust", "Glutes"],
  ["Walking lunge", "Glutes"],
  ["Standing calf raise", "Calves"],
  ["Hanging knee raise", "Core"],
  ["Cable crunch", "Core"],
  ["Plank", "Core"],
];

export async function seedIfEmpty() {
  const profile = await query("select id from profile where id = 1");
  if (profile.length === 0) {
    await query(
      `insert into profile (id, name, display_name, job, timezone, onboarded)
       values (1, 'Kenil', 'Dr. Kenil Shah', 'ICU Physician', 'Asia/Kolkata', false)`,
    );
  }

  const settings = await query("select key from settings where key = 'app'");
  if (settings.length === 0) {
    await query("insert into settings (key, value) values ('app', $1::jsonb)", [
      JSON.stringify(DEFAULT_SETTINGS),
    ]);
  }

  const rules = await query("select key from earning_rules limit 1");
  if (rules.length === 0) {
    const rows: Array<[string, string, number, number]> = [
      ["sadhana", "Complete Sadhana", 2000, 15],
      ["gym", "Complete planned gym session", 10000, 40],
      ["study", "Complete quality study session", 5000, 25],
      ["video", "Publish a video", 10000, 35],
      ["smoke_free", "Smoke-free day", 3000, 20],
      ["energy_free", "Energy-drink-free day", 2000, 10],
      ["weekly_review", "Complete weekly review", 5000, 20],
      ["vocal", "Complete vocal practice", 1500, 12],
    ];
    for (const [key, label, amount, xp] of rows) {
      await query(
        "insert into earning_rules (key, label, amount_paise, xp) values ($1,$2,$3,$4)",
        [key, label, amount, xp],
      );
    }
  }

  const commitments = await query("select id from commitments limit 1");
  if (commitments.length === 0) {
    const items = [
      ["sadhana", "Naam Mantra Jap", "Daily spiritual practice. Consistency over duration.", "sadhana", "daily", [0, 1, 2, 3, 4, 5, 6], 20, 15, "Confirm the practice was done.", 15, 2000, 1, "sadhana"],
      ["gym", "Planned gym session", "Progressive training. No reward on planned rest days.", "fitness", "weekdays", [1, 2, 3, 5, 6], 60, 20, "Log a completed session or rescue workout.", 40, 10000, 2, "gym"],
      ["study", "Quality study", "45 minutes with notes or active recall.", "study", "daily", [0, 1, 2, 3, 4, 5, 6], 45, 20, "Log a study session with notes or recall.", 25, 5000, 2, "study"],
      ["content", "Content production block", "Move one video forward, or publish.", "content", "daily", [0, 1, 2, 3, 4, 5, 6], 40, 15, "Advance the pipeline. Payment only on publication.", 15, 0, 3, null],
      ["vocal", "Vocal practice", "10 minutes of voice work.", "social", "daily", [0, 1, 2, 3, 4, 5, 6], 10, 5, "Complete the practice block.", 12, 1500, 3, "vocal"],
      ["smoke_check", "Cigarettes at or under target", "Log each cigarette with +1. The day counts when the total stays at or under the taper target.", "smoking", "daily", [0, 1, 2, 3, 4, 5, 6], null, null, "Today's cigarette count is at or under the taper target.", 10, 0, 1, null],
      ["energy_check", "Energy drink check-in", "Log caffeine and energy drinks. A free day is earned at day close.", "energy", "daily", [0, 1, 2, 3, 4, 5, 6], null, null, "Record energy drink intake.", 8, 0, 2, null],
    ] as const;

    for (const item of items) {
      await query(
        `insert into commitments (
          slug, name, description, category, schedule_kind, weekdays, target_minutes, minimum_minutes,
          completion_criteria, xp_reward, money_reward_paise, priority, reward_rule
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [...item],
      );
    }
  }

  const exerciseCount = await query("select id from exercises limit 1");
  if (exerciseCount.length === 0) {
    for (const [name, category] of EXERCISES) {
      await query("insert into exercises (name, category) values ($1,$2)", [name, category]);
    }
  }

  const social = await query("select id from social_missions limit 1");
  if (social.length === 0) {
    const missions = [
      ["Give a genuine compliment", "Say one specific, honest compliment today.", 1],
      ["Ask an open-ended question", "Ask someone a question that cannot be answered with yes or no.", 1],
      ["Speak for two minutes", "Talk about an unfamiliar topic for two minutes, aloud.", 2],
      ["Initiate a conversation", "Start a short conversation with someone you do not usually approach.", 2],
      ["Share an opinion", "State a preference or view without over-explaining.", 3],
      ["Meet someone new", "Introduce yourself in a low-pressure setting.", 3],
    ];
    for (const [title, detail, level] of missions) {
      await query("insert into social_missions (title, detail, level) values ($1,$2,$3)", [
        title,
        detail,
        level,
      ]);
    }
  }

  const nrt = await query("select id from nrt_plan where id = 1");
  if (nrt.length === 0) {
    await query(
      "insert into nrt_plan (id, stage, product, clinician_notes, dependence_notes) values (1, 1, '', '', '')",
    );
  }

  const memory = await query("select id from ai_memory limit 1");
  if (memory.length === 0) {
    const notes = [
      ["goal", "Quit smoking by 23 January 2027, at least 10 days before the wedding on 2 February 2027."],
      ["goal", "Stop energy drinks by 27 December 2026. Prefer a taper if caffeine intake is substantial."],
      ["goal", "Physical transformation deadline June 2027. Gym target 5 sessions per week."],
      ["preference", "Never impose a fixed bedtime or wake time. Hospital emergencies are not discipline failures."],
      ["preference", "Sadhana is a consistency practice, not a duration contest."],
      ["plan", "Earn spending permission through completed actions. Monthly cap ₹20,000. Start from zero."],
    ];
    for (const [kind, content] of notes) {
      await query("insert into ai_memory (kind, content) values ($1,$2)", [kind, content]);
    }
  }
}
