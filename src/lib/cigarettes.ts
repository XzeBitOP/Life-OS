import { query } from "./db";
import { awardEarning } from "./economy";
import {
  averageCount,
  cigaretteDayState,
  daysWithinTarget,
  nextTaperTarget,
  startingTaperTarget,
  weekDelta,
} from "./cigarette-rules";
import { smokeFreeStreak } from "./rules";
import { getProfile, getSettings, saveSettings } from "./settings";
import { addDays, localDate, weekStart } from "./time";
import { addXp } from "./xp";

const UNDO_MS = 15_000;
const UNDER_TARGET_XP = 15;

function dayKey(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").slice(0, 10);
}

async function countFor(date: string) {
  const rows = await query<{ count: string }>(
    "select count(*)::text as count from cigarette_events where local_date = $1",
    [date],
  );
  return Number(rows[0]?.count ?? 0);
}

async function targetFor(date: string, fallback: number) {
  const rows = await query<{ target: number | null }>(
    "select target from smoking_logs where local_date = $1",
    [date],
  );
  if (rows[0]?.target != null) return Number(rows[0].target);
  return fallback;
}

export async function ensureTaperTarget() {
  const settings = await getSettings();
  const stored = await query<{ value: Record<string, unknown> }>("select value from settings where key = 'app'");
  const raw = stored[0]?.value ?? {};
  if (raw.smokingTargetSeeded) return settings.smokingDailyTarget;

  const profile = await getProfile();
  const today = localDate(profile.timezone);
  const from = addDays(today, -13);
  const rows = await query<{ local_date: string; cigarettes: number }>(
    "select local_date, cigarettes from smoking_logs where local_date >= $1 and local_date <= $2 order by local_date",
    [from, today],
  );
  const average = rows.length > 0 ? averageCount(rows.map((row) => Number(row.cigarettes))) : 0;
  const target = startingTaperTarget(average, settings.smokingDailyTarget || settings.smokingBaseline);
  const items = settings.dailyQuestItems.map((item) =>
    item.commitmentSlug === "smoke_check" ? { ...item, label: "Cigarettes at or under target" } : item,
  );
  await saveSettings({
    smokingDailyTarget: target,
    dailyQuestItems: items,
    smokingTargetSeeded: true,
  });
  return target;
}

export async function syncSmokingDay(date: string) {
  const target = await ensureTaperTarget();
  const count = await countFor(date);
  const existing = await query<{ target: number | null; notes: string; nrt_used: boolean }>(
    "select target, notes, nrt_used from smoking_logs where local_date = $1",
    [date],
  );
  const dayTarget = existing[0]?.target ?? target;
  const first = await query<{ smoked_at: string }>(
    "select smoked_at from cigarette_events where local_date = $1 order by smoked_at asc limit 1",
    [date],
  );
  await query(
    `insert into smoking_logs (local_date, cigarettes, first_cigarette_at, nrt_used, notes, target)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (local_date) do update set
       cigarettes = excluded.cigarettes,
       first_cigarette_at = excluded.first_cigarette_at,
       target = coalesce(smoking_logs.target, excluded.target)`,
    [date, count, first[0]?.smoked_at ?? null, Boolean(existing[0]?.nrt_used), existing[0]?.notes ?? "", dayTarget],
  );

  const { ensureDay } = await import("./domain");
  await ensureDay(date);
  const within = count <= dayTarget;
  await query(
    `update commitment_logs
     set status = $2,
         notes = $3,
         completed_at = case when $2 = 'completed' then coalesce(completed_at, now()) else null end,
         updated_at = now()
     from commitments
     where commitment_logs.commitment_id = commitments.id
       and commitments.slug = 'smoke_check'
       and commitment_logs.local_date = $1
       and commitment_logs.status is distinct from $2`,
    [date, within ? "completed" : "pending", `${count} cigarettes · target ${dayTarget}`],
  );
  return { date, ...cigaretteDayState(count, dayTarget) };
}

async function daySeries(from: string, to: string) {
  const settings = await getSettings();
  const fallback = settings.smokingDailyTarget;
  const logs = await query<{ local_date: string; cigarettes: number; target: number | null }>(
    "select local_date, cigarettes, target from smoking_logs where local_date >= $1 and local_date <= $2",
    [from, to],
  );
  const counts = await query<{ local_date: string; count: string }>(
    `select local_date, count(*)::text as count
     from cigarette_events
     where local_date >= $1 and local_date <= $2
     group by local_date`,
    [from, to],
  );
  const logMap = new Map(logs.map((row) => [dayKey(row.local_date), row]));
  const countMap = new Map(counts.map((row) => [dayKey(row.local_date), Number(row.count)]));
  const days: Array<{ date: string; count: number; target: number }> = [];
  for (let cursor = from; cursor <= to; cursor = addDays(cursor, 1)) {
    const log = logMap.get(cursor);
    const count = countMap.has(cursor) ? (countMap.get(cursor) ?? 0) : Number(log?.cigarettes ?? 0);
    days.push({ date: cursor, count, target: log?.target ?? fallback });
  }
  return days;
}

export async function settleSmokingDays() {
  const profile = await getProfile();
  const today = localDate(profile.timezone);
  await ensureTaperTarget();
  const first = (
    await query<{ start: string | null }>(
      `select min(day)::text as start from (
         select local_date as day from smoking_logs
         union
         select local_date as day from cigarette_events
       ) tracked`,
    )
  )[0]?.start?.slice(0, 10);
  if (!first) return;
  const start = first > addDays(today, -14) ? first : addDays(today, -14);
  for (let cursor = start; cursor < today; cursor = addDays(cursor, 1)) {
    const day = await syncSmokingDay(cursor);
    if (day.within) {
      await addXp(UNDER_TARGET_XP, "Stayed at or under the cigarette target", "smoke_under_target", cursor, cursor);
    } else {
      await query("delete from xp_events where source_type = 'smoke_under_target' and source_id = $1", [cursor]);
    }
    if (day.count === 0) {
      await awardEarning({
        tz: profile.timezone,
        ruleKey: "smoke_free",
        sourceType: "smoke_free",
        sourceId: cursor,
        description: "Smoke-free day",
        localDate: cursor,
      });
    }
  }
}

export async function smokingWeekSummary(week?: string) {
  const profile = await getProfile();
  const today = localDate(profile.timezone);
  const start = week ?? weekStart(today, profile.timezone);
  const end = addDays(start, 6);
  const previousStart = addDays(start, -7);
  const currentDays = await daySeries(start, end < today ? end : today);
  const previousDays = await daySeries(previousStart, addDays(start, -1));
  const total = currentDays.reduce((sum, day) => sum + day.count, 0);
  const previousTotal = previousDays.reduce((sum, day) => sum + day.count, 0);
  return {
    weekStart: start,
    total,
    previousTotal,
    change: weekDelta(total, previousTotal),
    daysUnderTarget: daysWithinTarget(currentDays),
    daysCounted: currentDays.length,
  };
}

export async function smokingView() {
  await settleSmokingDays();
  const profile = await getProfile();
  const settings = await getSettings();
  const date = localDate(profile.timezone);
  const today = await syncSmokingDay(date);
  const yesterdayDate = addDays(date, -1);
  const yesterdayCount = await countFor(yesterdayDate);
  const yesterdayTarget = await targetFor(yesterdayDate, today.target);
  const yesterday = { count: yesterdayCount, target: yesterdayTarget };
  const chartFrom = addDays(date, -20);
  const chart = await daySeries(chartFrom, date);
  const last7 = chart.slice(-7).map((day) => day.count);
  const tracked = await daySeries(
    (await query<{ start: string | null }>(
      "select min(local_date)::text as start from smoking_logs",
    ))[0]?.start?.slice(0, 10) || date,
    date,
  );
  const streak = smokeFreeStreak(
    tracked.map((day) => ({ date: day.date, cigarettes: day.count })),
    date,
  );
  const events = await query<{ id: string; smoked_at: string; local_date: string; source: string; note: string }>(
    `select id, smoked_at, local_date, source, note
     from cigarette_events
     where local_date >= $1
     order by smoked_at desc
     limit 40`,
    [addDays(date, -2)],
  );
  const cravings = await query("select * from craving_logs where kind = 'smoking' order by created_at desc limit 30");
  const plan = (await query("select * from nrt_plan where id = 1"))[0];
  const nrt = await query("select * from nrt_logs order by created_at desc limit 20");
  const smoked = tracked.reduce((sum, day) => sum + day.count, 0);
  const avoided = Math.max(0, tracked.length * settings.smokingBaseline - smoked);
  const week = await smokingWeekSummary();
  return {
    date,
    quitDate: settings.smokingQuitDate,
    weddingDate: settings.weddingDate,
    baseline: settings.smokingBaseline,
    target: today.target,
    today: today.count,
    yesterday: yesterday.count,
    average7: averageCount(last7),
    warning: today.warning,
    over: today.over,
    within: today.within,
    chart,
    events: events.map((event) => ({ ...event, local_date: dayKey(event.local_date) })),
    lastEventId: events[0]?.id ?? null,
    streak,
    showStreak: today.count === 0,
    moneySavedPaise: avoided * settings.cigarettePricePaise,
    cigarettesAvoided: avoided,
    cravings,
    plan,
    nrt,
    week,
    logs: tracked.slice().reverse().slice(0, 60),
  };
}

export async function tapCigarette(note = "") {
  const profile = await getProfile();
  const now = new Date();
  const date = localDate(profile.timezone, now);
  await ensureTaperTarget();
  const rows = await query<{ id: string; smoked_at: string }>(
    `insert into cigarette_events (smoked_at, local_date, source, note)
     values ($1,$2,'tap',$3)
     returning id, smoked_at`,
    [now.toISOString(), date, note],
  );
  await syncSmokingDay(date);
  return { event: rows[0], view: await smokingView() };
}

export async function undoLastCigarette() {
  const latest = await query<{ id: string; local_date: string; created_at: string }>(
    "select id, local_date, created_at from cigarette_events order by created_at desc, smoked_at desc limit 1",
  );
  const event = latest[0];
  if (!event) throw Object.assign(new Error("There is no cigarette tap to undo."), { status: 400 });
  const age = Date.now() - new Date(event.created_at).getTime();
  if (age > UNDO_MS) {
    throw Object.assign(new Error("Undo is only available for about 10 seconds. Delete the entry instead."), { status: 400 });
  }
  await query("delete from cigarette_events where id = $1", [event.id]);
  await syncSmokingDay(dayKey(event.local_date));
  await settleSmokingDays();
  return smokingView();
}

export async function deleteCigarette(id: string) {
  const rows = await query<{ id: string; local_date: string }>(
    "select id, local_date from cigarette_events where id = $1",
    [id],
  );
  if (!rows[0]) throw Object.assign(new Error("That cigarette entry was not found."), { status: 404 });
  await query("delete from cigarette_events where id = $1", [id]);
  await syncSmokingDay(dayKey(rows[0].local_date));
  await settleSmokingDays();
  return smokingView();
}

export async function backfillCigarettes(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 30) {
    throw Object.assign(new Error("Backfill between 1 and 30 cigarettes."), { status: 400 });
  }
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  await ensureTaperTarget();
  for (let index = 0; index < count; index += 1) {
    await query(
      `insert into cigarette_events (smoked_at, local_date, source, note)
       values (now(), $1, 'backfill', 'Forgot to log earlier today')`,
      [date],
    );
  }
  await syncSmokingDay(date);
  return smokingView();
}

export async function rejectBulkSmokingLog() {
  throw Object.assign(
    new Error("Log each cigarette with +1. Use backfill only for cigarettes you forgot earlier today."),
    { status: 400 },
  );
}

export { nextTaperTarget };
