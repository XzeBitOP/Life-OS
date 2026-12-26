import { query } from "./db";
import { getProfile } from "./settings";
import { localDate } from "./time";
import { smokeFreeStreak } from "./rules";
import { levelFromXp, totalXp } from "./xp";

const CATALOG: Array<{ key: string; name: string; rule: string }> = [
  { key: "initiate", name: "Initiate", rule: "Enter the system." },
  { key: "clean_air", name: "Clean Air", rule: "3 smoke-free days." },
  { key: "smoke_hunter_7", name: "Smoke-Free Hunter: 7 days", rule: "7 smoke-free days." },
  { key: "smoke_hunter_30", name: "Smoke-Free Hunter: 30 days", rule: "30 smoke-free days." },
  { key: "steady_practice", name: "Steady Practice", rule: "14-day Sadhana streak." },
  { key: "iron_week", name: "Iron Week", rule: "5 gym sessions in one week." },
  { key: "first_resist", name: "Held the Line", rule: "Resist one craving after the breathing quest." },
  { key: "questbound", name: "Questbound", rule: "Complete 7 daily quests." },
  { key: "penalty_survivor", name: "Penalty Survivor", rule: "Clear a penalty zone." },
  { key: "level_5", name: "Awakened", rule: "Reach level 5." },
  { key: "ledger", name: "Earned the Spend", rule: "Earn the first reward." },
];

export async function ensureTitleCatalog() {
  for (const title of CATALOG) {
    await query(
      `insert into titles (key, name, rule) values ($1,$2,$3)
       on conflict (key) do update set name = excluded.name, rule = excluded.rule`,
      [title.key, title.name, title.rule],
    );
  }
}

function dayKey(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return text.slice(0, 10);
}

export async function evaluateTitles() {
  await ensureTitleCatalog();
  const profile = await getProfile();
  const today = localDate(profile.timezone);
  const smoke = await query<{ local_date: string | Date; cigarettes: number }>(
    "select local_date, cigarettes from smoking_logs order by local_date",
  );
  const streak = smokeFreeStreak(
    smoke.map((row) => ({ date: dayKey(row.local_date), cigarettes: Number(row.cigarettes) })),
    today,
  );
  const sadhana = await streakCount("sadhana");
  const gymWeek = await query<{ count: string }>(
    `select count(*)::text as count from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where c.slug = 'gym' and l.status in ('completed','partially_completed')
       and l.local_date >= date_trunc('week', $1::date)::date`,
    [today],
  );
  const resisted = await query<{ count: string }>(
    "select count(*)::text as count from craving_logs where resisted = true",
  );
  const quests = await query<{ count: string }>(
    "select count(*)::text as count from daily_quest_days where status in ('complete','recovered')",
  );
  const recovered = await query<{ count: string }>(
    "select count(*)::text as count from daily_quest_days where status = 'recovered'",
  );
  const earned = await query<{ count: string }>("select count(*)::text as count from ledger where kind = 'earn'");
  const level = levelFromXp(await totalXp()).level;

  const checks: Record<string, boolean> = {
    initiate: true,
    clean_air: streak.best >= 3 || streak.current >= 3,
    smoke_hunter_7: streak.best >= 7 || streak.current >= 7,
    smoke_hunter_30: streak.best >= 30 || streak.current >= 30,
    steady_practice: sadhana >= 14,
    iron_week: Number(gymWeek[0]?.count ?? 0) >= 5,
    first_resist: Number(resisted[0]?.count ?? 0) >= 1,
    questbound: Number(quests[0]?.count ?? 0) >= 7,
    penalty_survivor: Number(recovered[0]?.count ?? 0) >= 1,
    level_5: level >= 5,
    ledger: Number(earned[0]?.count ?? 0) >= 1,
  };

  const newly: Array<{ key: string; name: string }> = [];
  for (const [key, ok] of Object.entries(checks)) {
    if (!ok) continue;
    const updated = await query<{ key: string; name: string }>(
      `update titles set unlocked_at = now()
       where key = $1 and unlocked_at is null
       returning key, name`,
      [key],
    );
    if (updated[0]) newly.push(updated[0]);
  }
  return newly;
}

async function streakCount(slug: string) {
  const profile = await getProfile();
  const today = localDate(profile.timezone);
  const rows = await query<{ local_date: string | Date; status: string }>(
    `select l.local_date, l.status from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where c.slug = $1`,
    [slug],
  );
  const map = new Map(rows.map((row) => [dayKey(row.local_date), row.status]));
  let streak = 0;
  let cursor = today;
  const done = (status?: string) => status === "completed" || status === "partially_completed";
  if (!done(map.get(today))) {
    const prev = new Date(`${today}T00:00:00.000Z`);
    prev.setUTCDate(prev.getUTCDate() - 1);
    cursor = prev.toISOString().slice(0, 10);
  }
  while (done(map.get(cursor))) {
    streak += 1;
    const prev = new Date(`${cursor}T00:00:00.000Z`);
    prev.setUTCDate(prev.getUTCDate() - 1);
    cursor = prev.toISOString().slice(0, 10);
  }
  return streak;
}

export async function titleState() {
  await evaluateTitles();
  const profile = await query<{ equipped_title: string | null }>("select equipped_title from profile where id = 1");
  const titles = await query<{ key: string; name: string; rule: string; unlocked_at: string | null }>(
    "select key, name, rule, unlocked_at from titles order by unlocked_at nulls last, name",
  );
  const pending = await query<{ key: string; name: string }>(
    "select key, name from titles where unlocked_at is not null and announced_at is null order by unlocked_at",
  );
  const equipped = titles.find((title) => title.key === profile[0]?.equipped_title && title.unlocked_at);
  return {
    equipped: equipped?.name ?? null,
    equippedKey: equipped?.key ?? null,
    titles,
    pending,
  };
}

export async function equipTitle(key: string) {
  const rows = await query("select key from titles where key = $1 and unlocked_at is not null", [key]);
  if (rows.length === 0) throw Object.assign(new Error("That title is not unlocked."), { status: 400 });
  await query("update profile set equipped_title = $1, updated_at = now() where id = 1", [key]);
  return titleState();
}

export async function announceTitles() {
  const pending = await query<{ key: string; name: string }>(
    "select key, name from titles where unlocked_at is not null and announced_at is null",
  );
  if (pending.length > 0) {
    await query("update titles set announced_at = now() where unlocked_at is not null and announced_at is null");
  }
  return pending;
}

export async function titlesUnlockedSince(iso: string) {
  return query<{ name: string; unlocked_at: string }>(
    "select name, unlocked_at from titles where unlocked_at >= $1 order by unlocked_at",
    [iso],
  );
}
