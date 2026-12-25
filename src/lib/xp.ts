import { query } from "./db";

export function levelFromXp(xp: number) {
  let level = 1;
  let need = 80;
  let remaining = xp;
  while (remaining >= need) {
    remaining -= need;
    level += 1;
    need = Math.round(need * 1.18);
  }
  return { level, intoLevel: remaining, nextLevel: need };
}

export function titleFor(input: {
  smokeFreeDays: number;
  gymWeek: number;
  sadhanaStreak: number;
  level: number;
}) {
  if (input.smokeFreeDays >= 10) return "Wedding Ready";
  if (input.smokeFreeDays >= 3) return "Clean Air";
  if (input.sadhanaStreak >= 14) return "Steady Practice";
  if (input.gymWeek >= 5) return "Iron Week";
  if (input.level >= 10) return "Disciplined Operator";
  if (input.level >= 5) return "Awakened";
  return "Initiate";
}

export async function totalXp() {
  const rows = await query<{ total: string }>("select coalesce(sum(amount),0)::text as total from xp_events");
  return Number(rows[0]?.total ?? 0);
}

export async function addXp(amount: number, reason: string, sourceType: string, sourceId: string, date: string) {
  await query(
    `insert into xp_events (amount, reason, source_type, source_id, local_date)
     values ($1,$2,$3,$4,$5)
     on conflict do nothing`,
    [amount, reason, sourceType, sourceId, date],
  );
}
