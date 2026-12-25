import { query } from "./db";
import { awardEarning, getBalance, ledgerList, recordExpense } from "./economy";
import { completeChat, completeJson, SYSTEM_PROMPT } from "./ai";
import { getProfile, getSettings, saveSettings, type AppSettings } from "./settings";
import { addDays, localDate, monthKey, weekStart, weekdayIndex } from "./time";
import { addXp, levelFromXp, titleFor, totalXp } from "./xp";
import { hourBucket, improvementTarget, resistedRate, smokeFreeStreak, statScore } from "./rules";
import { evaluateDailyQuest } from "./daily-quest";
import { titleState } from "./titles";
import { z } from "zod";

async function gymDay(date: string, timeZone: string) {
  const { resolvedDay, overrideFor } = await import("./schedule");
  const day = await resolvedDay(date, timeZone);
  if (day.gymStart) return true;
  const override = await overrideFor(date);
  return Boolean(override?.swapped_to_tube && weekdayIndex(date, timeZone) !== 0);
}

const STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "partially_completed",
  "rescheduled",
  "excused",
  "missed",
] as const;

function day(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").slice(0, 10);
}

function num(value: unknown) {
  return Number(value ?? 0);
}

export async function ensureDay(date?: string) {
  const profile = await getProfile();
  const local = date ?? localDate(profile.timezone);
  const weekday = weekdayIndex(local, profile.timezone);
  const commitments = await query<{ id: string; schedule_kind: string; weekdays: number[] }>(
    "select id, schedule_kind, weekdays from commitments where active = true",
  );
  for (const commitment of commitments) {
    const days = commitment.weekdays ?? [];
    if (commitment.schedule_kind === "weekdays" && !days.includes(weekday)) continue;
    await query(
      `insert into commitment_logs (commitment_id, local_date, status)
       values ($1,$2,'pending')
       on conflict (commitment_id, local_date) do nothing`,
      [commitment.id, local],
    );
  }
  return local;
}

export async function todayCommitments() {
  const profile = await getProfile();
  const date = await ensureDay();
  const rows = await query(
    `select l.id as log_id, l.status, l.minutes, l.notes, l.evidence, l.postpone_count,
            c.id, c.slug, c.name, c.description, c.category, c.target_minutes, c.minimum_minutes,
            c.completion_criteria, c.xp_reward, c.money_reward_paise, c.priority, c.minimum_version
     from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where l.local_date = $1
     order by c.priority asc, c.name asc`,
    [date],
  );
  return { date, timezone: profile.timezone, items: rows };
}

export async function setCommitmentStatus(input: {
  logId: string;
  status: string;
  minutes?: number;
  notes?: string;
  evidence?: string;
  reason?: string;
}) {
  if (!STATUSES.includes(input.status as (typeof STATUSES)[number])) {
    throw Object.assign(new Error("Unknown status."), { status: 400 });
  }
  const profile = await getProfile();
  const settings = await getSettings();
  const rows = await query<{
    id: string;
    status: string;
    notes: string;
    local_date: string;
    slug: string;
    name: string;
    category: string;
    commitment_id: string;
  }>(
    `select l.id, l.status, l.notes, l.local_date, c.slug, c.name, c.category, c.id as commitment_id
     from commitment_logs l join commitments c on c.id = l.commitment_id
     where l.id = $1`,
    [input.logId],
  );
  const log = rows[0];
  if (!log) throw Object.assign(new Error("Commitment log not found."), { status: 404 });
  const date = day(log.local_date);

  if (log.slug === "study" && (input.status === "completed" || input.status === "partially_completed")) {
    const sessions = await query<{ minutes: number; notes: string; active_recall: boolean; quiz_score: number | null }>(
      "select minutes, notes, active_recall, quiz_score from study_sessions where local_date = $1",
      [date],
    );
    const minutes = sessions.reduce((sum, session) => sum + num(session.minutes), 0) || num(input.minutes);
    const quality =
      sessions.some((session) => session.active_recall || session.quiz_score != null || (session.notes || "").length >= 20) ||
      (input.notes || "").length >= 20;
    if (input.status === "completed" && (minutes < 20 || !quality)) {
      throw Object.assign(
        new Error("Log what you studied, or mark active recall, before completing study."),
        { status: 400 },
      );
    }
  }

  await query(
    `update commitment_logs
     set status = $2, minutes = coalesce($3, minutes), notes = coalesce($4, notes),
         evidence = coalesce($5, evidence),
         completed_at = case when $2 in ('completed','partially_completed') then now() else completed_at end,
         started_at = case when $2 = 'in_progress' and started_at is null then now() else started_at end,
         updated_at = now()
     where id = $1`,
    [input.logId, input.status, input.minutes ?? null, input.notes ?? null, input.evidence ?? null],
  );
  await query(
    `insert into commitment_audit (log_id, previous_status, new_status, previous_notes, new_notes, reason)
     values ($1,$2,$3,$4,$5,$6)`,
    [log.id, log.status, input.status, log.notes, input.notes ?? log.notes, input.reason ?? "manual update"],
  );

  const before = levelFromXp(await totalXp()).level;
  let reward: { awarded: boolean; amountPaise: number; reason: string } | null = null;
  const done = input.status === "completed" || input.status === "partially_completed";

  if (done && log.slug === "sadhana") {
    const minutes = num(input.minutes);
    if (minutes > 0) {
      await query(
        `insert into sadhana_logs (local_date, minutes, completed, minimum_only, notes)
         values ($1,$2,true,$3,$4)
         on conflict (local_date) do update set minutes = excluded.minutes, completed = true,
           minimum_only = excluded.minimum_only, notes = excluded.notes`,
        [date, minutes, minutes < settings.sadhanaTargetMinutes, input.notes ?? ""],
      );
    }
    if (minutes >= settings.sadhanaMinimumMinutes || input.status === "completed") {
      reward = await awardEarning({
        tz: profile.timezone,
        ruleKey: "sadhana",
        sourceType: "sadhana",
        sourceId: date,
        description: "Sadhana completed",
        localDate: date,
      });
    }
  }

  if (done && log.slug === "gym") {
    const weekday = weekdayIndex(date, profile.timezone);
    const pain = await query("select id from workouts where local_date = $1 and pain_or_illness = true", [date]);
    if (pain.length > 0) {
      reward = { awarded: false, amountPaise: 0, reason: "pain_or_illness" };
    } else if (!(await gymDay(date, profile.timezone))) {
      reward = { awarded: false, amountPaise: 0, reason: "rest_day" };
    } else {
      reward = await awardEarning({
        tz: profile.timezone,
        ruleKey: "gym",
        sourceType: "gym",
        sourceId: date,
        description: "Planned gym session",
        localDate: date,
      });
    }
  }

  if (input.status === "completed" && log.slug === "study") {
    reward = await awardEarning({
      tz: profile.timezone,
      ruleKey: "study",
      sourceType: "study",
      sourceId: date,
      description: "Quality study session",
      localDate: date,
    });
  }

  if (done && log.slug === "vocal") {
    reward = await awardEarning({
      tz: profile.timezone,
      ruleKey: "vocal",
      sourceType: "vocal",
      sourceId: date,
      description: "Vocal practice",
      localDate: date,
    });
  }

  if (done && !reward) {
    await addXp(8, log.name, "commitment", `${log.slug}:${date}`, date);
  }

  const afterXp = await totalXp();
  const after = levelFromXp(afterXp).level;
  return {
    ok: true,
    reward,
    levelUp: after > before,
    level: after,
    xp: afterXp,
  };
}

export async function closeDayChecks() {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  const smoke = await query<{ cigarettes: number }>("select cigarettes from smoking_logs where local_date = $1", [date]);
  const energy = await query("select id from caffeine_logs where local_date = $1 and kind = 'energy_drink'", [date]);
  const energyCheck = await query<{ status: string }>(
    `select l.status from commitment_logs l join commitments c on c.id = l.commitment_id
     where c.slug = 'energy_check' and l.local_date = $1`,
    [date],
  );
  const results = [];
  if (smoke[0] && num(smoke[0].cigarettes) === 0) {
    results.push(
      await awardEarning({
        tz: profile.timezone,
        ruleKey: "smoke_free",
        sourceType: "smoke_free",
        sourceId: date,
        description: "Smoke-free day",
        localDate: date,
      }),
    );
  }
  if (energyCheck[0]?.status === "completed" && energy.length === 0) {
    results.push(
      await awardEarning({
        tz: profile.timezone,
        ruleKey: "energy_free",
        sourceType: "energy_free",
        sourceId: date,
        description: "Energy-drink-free day",
        localDate: date,
      }),
    );
  }
  return { date, results };
}

export async function dashboard() {
  const profile = await getProfile();
  const settings = await getSettings();
  const date = await ensureDay();
  const commitments = await todayCommitments();
  const balance = await getBalance(profile.timezone, date);
  const xp = await totalXp();
  const level = levelFromXp(xp);
  const shift = (
    await query(
      "select * from shifts where local_date = $1 order by created_at desc limit 1",
      [date],
    )
  )[0] as Record<string, unknown> | undefined;

  const smokeDays = await query<{ local_date: string; cigarettes: number }>(
    "select local_date, cigarettes from smoking_logs order by local_date asc",
  );
  const streak = smokeFreeStreak(
    smokeDays.map((row) => ({ date: day(row.local_date), cigarettes: num(row.cigarettes) })),
    date,
  );

  const energyDays = await query<{ local_date: string }>(
    "select distinct local_date from caffeine_logs where kind = 'energy_drink' order by local_date asc",
  );
  const energySet = new Set(energyDays.map((row) => day(row.local_date)));
  let energyStreak = 0;
  let cursor = energySet.has(date) ? addDays(date, -1) : date;
  const checks = await query<{ local_date: string; status: string }>(
    `select l.local_date, l.status from commitment_logs l join commitments c on c.id = l.commitment_id where c.slug = 'energy_check'`,
  );
  const checkMap = new Map(checks.map((row) => [day(row.local_date), row.status]));
  while (checkMap.get(cursor) === "completed" && !energySet.has(cursor)) {
    energyStreak += 1;
    cursor = addDays(cursor, -1);
  }

  const week = weekStart(date, profile.timezone);
  const gymWeek = await query<{ count: string }>(
    `select count(*)::text as count from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where c.slug = 'gym' and l.status in ('completed','partially_completed')
       and l.local_date >= $1 and l.local_date <= $2`,
    [week, addDays(week, 6)],
  );
  const studyToday = await query<{ minutes: string }>(
    "select coalesce(sum(minutes),0)::text as minutes from study_sessions where local_date = $1",
    [date],
  );
  const publishedWeek = await query<{ count: string }>(
    `select count(*)::text as count from content_items
     where stage = 'PUBLISHED' and publication_date >= $1 and publication_date <= $2`,
    [week, addDays(week, 6)],
  );
  const sadhana = await query<{ completed: boolean; minutes: number }>(
    "select completed, minutes from sadhana_logs where local_date = $1",
    [date],
  );
  const sadhanaStreak = await streakOf("sadhana");

  const items = commitments.items as Array<{ status: string; name: string; category: string; slug: string }>;
  const completed = items.filter((item) => item.status === "completed" || item.status === "partially_completed");
  const pending = items.filter((item) => item.status === "pending" || item.status === "in_progress" || item.status === "rescheduled");
  const dailyXp = await query<{ total: string }>(
    "select coalesce(sum(amount),0)::text as total from xp_events where local_date = $1",
    [date],
  );
  const dailyEarn = await query<{ total: string }>(
    "select coalesce(sum(amount_paise),0)::text as total from ledger where kind = 'earn' and local_date = $1",
    [date],
  );

  const weekLogs = await query<{ status: string }>(
    `select status from commitment_logs where local_date >= $1 and local_date <= $2`,
    [week, date],
  );
  const weekDone = weekLogs.filter((row) => row.status === "completed" || row.status === "partially_completed").length;
  const consistency = weekLogs.length ? weekDone / weekLogs.length : 0;

  const fatigue = shift?.fatigue != null ? num(shift.fatigue) : 0;
  const stats = await buildStats(date, week, settings, streak.current, consistency);
  const dailyQuest = await evaluateDailyQuest(date);
  const titles = await titleState();

  const message = accountabilityMessage({
    items,
    fatigue,
    extended: Boolean(shift?.extended_duty),
    emergency: Boolean(shift?.critical_interruption) || settings.emergencyMode,
    available: shift?.available_minutes != null ? num(shift.available_minutes) : null,
    gymWeek: num(gymWeek[0]?.count),
    gymTarget: settings.gymTargetPerWeek,
  });

  return {
    profile,
    settings: {
      soundMuted: settings.soundMuted,
      soundVolume: settings.soundVolume,
      smokingQuitDate: settings.smokingQuitDate,
      energyQuitDate: settings.energyQuitDate,
      weddingDate: settings.weddingDate,
      fitnessDeadline: settings.fitnessDeadline,
    },
    date,
    shift: shift
      ? {
          type: shift.shift_type,
          fatigue,
          extended: Boolean(shift.extended_duty),
          emergency: Boolean(shift.critical_interruption),
          availableMinutes: shift.available_minutes,
        }
      : null,
    commitments: items,
    completedCount: completed.length,
    pendingCount: pending.length,
    dailyXp: num(dailyXp[0]?.total),
    dailyEarnedPaise: num(dailyEarn[0]?.total),
    balance,
    weeklyConsistency: Math.round(consistency * 100),
    smokeFreeStreak: streak.current,
    smokeFreeBest: streak.best,
    energyFreeStreak: energyStreak,
    gymWeek: num(gymWeek[0]?.count),
    gymTarget: settings.gymTargetPerWeek,
    studyMinutes: num(studyToday[0]?.minutes),
    studyTarget: settings.studyTargetMinutes,
    publishedWeek: num(publishedWeek[0]?.count),
    contentTarget: settings.contentTargetPerWeek,
    sadhana: sadhana[0] ?? { completed: false, minutes: 0 },
    message,
    dailyQuest,
    titles,
    status: {
      level: level.level,
      xp,
      intoLevel: level.intoLevel,
      nextLevel: level.nextLevel,
      job: profile.job,
      title: titles.equipped || titleFor({
        smokeFreeDays: streak.current,
        gymWeek: num(gymWeek[0]?.count),
        sadhanaStreak,
        level: level.level,
      }),
      name: profile.display_name,
      ...stats,
    },
  };
}

async function streakOf(slug: string) {
  const profile = await getProfile();
  const today = localDate(profile.timezone);
  const rows = await query<{ local_date: string; status: string }>(
    `select l.local_date, l.status from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where c.slug = $1 order by l.local_date desc`,
    [slug],
  );
  let streak = 0;
  let cursor = today;
  const map = new Map(rows.map((row) => [day(row.local_date), row.status]));
  if (!["completed", "partially_completed"].includes(map.get(today) ?? "")) cursor = addDays(today, -1);
  while (["completed", "partially_completed"].includes(map.get(cursor) ?? "")) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

async function buildStats(
  date: string,
  week: string,
  settings: AppSettings,
  smokeStreak: number,
  consistency: number,
) {
  const since = addDays(date, -27);
  const gym = await query<{ count: string }>(
    `select count(*)::text as count from commitment_logs l join commitments c on c.id = l.commitment_id
     where c.slug = 'gym' and l.status in ('completed','partially_completed') and l.local_date >= $1`,
    [since],
  );
  const study = await query<{ minutes: string }>(
    "select coalesce(sum(minutes),0)::text as minutes from study_sessions where local_date >= $1",
    [since],
  );
  const social = await query<{ count: string }>(
    "select count(*)::text as count from social_missions where status = 'completed'",
  );
  const vocal = await query<{ count: string }>(
    "select count(*)::text as count from speaking_sessions where local_date >= $1",
    [since],
  );
  const cigarettes = await query<{ avg: string }>(
    "select coalesce(avg(cigarettes), $2)::text as avg from smoking_logs where local_date >= $1",
    [since, settings.smokingBaseline],
  );
  const energy = await query<{ count: string }>(
    "select count(*)::text as count from caffeine_logs where kind = 'energy_drink' and local_date >= $1",
    [since],
  );
  const shift = await query<{ fatigue: number | null }>(
    "select fatigue from shifts where local_date = $1 order by created_at desc limit 1",
    [date],
  );
  const fatigue = shift[0]?.fatigue != null ? num(shift[0].fatigue) : 2;
  const gymRatio = num(gym[0]?.count) / Math.max(1, settings.gymTargetPerWeek * 4);
  const studyRatio = num(study[0]?.minutes) / Math.max(1, settings.studyTargetMinutes * 28);
  const smokeRatio = 1 - Math.min(1, num(cigarettes[0]?.avg) / Math.max(1, settings.smokingBaseline));
  const energyRatio = 1 - Math.min(1, num(energy[0]?.count) / 28);
  const socialRatio = Math.min(1, (num(social[0]?.count) + num(vocal[0]?.count)) / 12);
  const str = statScore(gymRatio);
  const agi = statScore(consistency);
  const per = statScore(socialRatio);
  const vit = statScore((smokeRatio + energyRatio) / 2);
  const intel = statScore(studyRatio);
  const hpMax = 1000 + str * 10;
  const mpMax = 200 + intel * 8;
  const hp = Math.max(80, Math.round(hpMax * (1 - fatigue / 20)));
  const mp = Math.max(20, Math.round(mpMax * Math.min(1, 0.35 + studyRatio)));
  return {
    str,
    agi,
    per,
    vit,
    int: intel,
    fatigue,
    hp,
    hpMax,
    mp,
    mpMax,
    abilityPoints: Math.max(0, levelFromXp(await totalXp()).level - 1),
    smokeStreak,
    week,
  };
}

function accountabilityMessage(input: {
  items: Array<{ status: string; name: string; slug: string }>;
  fatigue: number;
  extended: boolean;
  emergency: boolean;
  available: number | null;
  gymWeek: number;
  gymTarget: number;
}) {
  if (input.emergency) {
    return "Emergency duty is logged. Recovery comes first. Non-essential work can be rescheduled without treating the emergency as a failure.";
  }
  if (input.fatigue >= 8) {
    return "Fatigue is high. Do the minimum honest version of today's commitments, and do not train through unsafe exhaustion.";
  }
  if (input.available != null && input.available <= 30) {
    const pending = input.items.filter((item) => item.status === "pending").slice(0, 2);
    return `You have about ${input.available} minutes. Prioritise ${pending.map((item) => item.name).join(" and ") || "recovery and a short check-in"}.`;
  }
  const done = input.items.filter((item) => item.status === "completed").map((item) => item.name);
  const pending = input.items.filter((item) => item.status === "pending" || item.status === "rescheduled");
  const gymLeft = Math.max(0, input.gymTarget - input.gymWeek);
  if (pending.length === 0) return "Today's listed commitments are closed. Log the day honestly and stop there.";
  return `${done.length ? `Completed: ${done.join(", ")}. ` : ""}${pending[0].name} is still open.${
    pending.some((item) => item.slug === "gym") ? ` ${gymLeft} gym session${gymLeft === 1 ? "" : "s"} remain against this week's target.` : ""
  } Do the next real action, not another postponement.`;
}

export async function saveShift(input: Record<string, unknown>) {
  const profile = await getProfile();
  const date = String(input.localDate || localDate(profile.timezone));
  await query(
    `insert into shifts (
      local_date, shift_type, start_at, end_at, reached_home_at, critical_interruption, extended_duty,
      sleep_minutes, fatigue, available_minutes, notes, sleep_kind
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      date,
      String(input.shiftType || "off"),
      input.startAt || null,
      input.endAt || null,
      input.reachedHomeAt || null,
      Boolean(input.criticalInterruption),
      Boolean(input.extendedDuty),
      input.sleepMinutes === "" || input.sleepMinutes == null ? null : Number(input.sleepMinutes),
      input.fatigue === "" || input.fatigue == null ? null : Number(input.fatigue),
      input.availableMinutes === "" || input.availableMinutes == null ? null : Number(input.availableMinutes),
      String(input.notes || ""),
      String(input.sleepKind || "night"),
    ],
  );
  await query("insert into audit_logs (action, detail) values ('shift', $1::jsonb)", [JSON.stringify(input)]);
  return { ok: true };
}

export async function listShifts() {
  return query("select * from shifts order by local_date desc, created_at desc limit 30");
}

export async function economyView() {
  const profile = await getProfile();
  const balance = await getBalance(profile.timezone);
  const rules = await query("select key, label, amount_paise, xp, active from earning_rules order by label");
  const ledger = await ledgerList();
  const missions = await query("select * from missions order by created_at desc");
  const spend = await query<{ category: string; total: string }>(
    `select category, coalesce(sum(amount_paise),0)::text as total
     from ledger where kind = 'spend' and month_key = $1 group by category order by total desc`,
    [balance.monthKey],
  );
  return {
    balance,
    rules,
    ledger,
    missions,
    breakdown: spend.map((row) => ({ category: row.category, totalPaise: num(row.total) })),
    disclaimer:
      "This is a self-enforced permission ledger. It does not move bank money or block payments. Essential food, medicine, and basic necessities are protected from punishment-based deprivation.",
  };
}

export async function addMission(input: {
  title: string;
  criteria: string;
  xp: number;
  moneyPaise: number;
  deadline?: string;
  requiresApproval?: boolean;
}) {
  if (!input.title?.trim() || !input.criteria?.trim()) {
    throw Object.assign(new Error("A mission needs a title and completion criteria."), { status: 400 });
  }
  await query(
    `insert into missions (title, criteria, xp, money_paise, deadline, requires_approval)
     values ($1,$2,$3,$4,$5,$6)`,
    [input.title.trim(), input.criteria.trim(), input.xp || 20, input.moneyPaise || 0, input.deadline || null, Boolean(input.requiresApproval)],
  );
}

export async function completeMission(id: string, approved: boolean) {
  const profile = await getProfile();
  const rows = await query<{ id: string; title: string; xp: number; money_paise: number; requires_approval: boolean; status: string }>(
    "select id, title, xp, money_paise, requires_approval, status from missions where id = $1",
    [id],
  );
  const mission = rows[0];
  if (!mission) throw Object.assign(new Error("Mission not found."), { status: 404 });
  if (mission.status === "completed") throw Object.assign(new Error("Mission already completed."), { status: 400 });
  if (mission.requires_approval && !approved) {
    throw Object.assign(new Error("This mission needs your explicit approval."), { status: 400 });
  }
  await query("update missions set status = 'completed', completed_at = now() where id = $1", [id]);
  await addXp(mission.xp, mission.title, "mission", id, localDate(profile.timezone));
  let reward = null;
  if (mission.money_paise > 0) {
    const settings = await getSettings();
    const balance = await getBalance(profile.timezone);
    const room = Math.max(0, settings.monthlyCapPaise - balance.earnedPaise);
    const amount = Math.min(mission.money_paise, room);
    if (amount > 0) {
      await query(
        `insert into ledger (kind, amount_paise, category, description, source_type, source_id, local_date, month_key)
         values ('earn',$1,'mission',$2,'mission',$3,$4,$5)`,
        [amount, mission.title, id, localDate(profile.timezone), monthKey(localDate(profile.timezone))],
      );
      reward = { awarded: true, amountPaise: amount };
    } else {
      reward = { awarded: false, amountPaise: 0, reason: "cap" };
    }
  }
  return { ok: true, reward };
}

export async function fitnessView() {
  const exercises = await query("select id, name, category from exercises order by category, name");
  const workouts = await query("select * from workouts order by local_date desc, created_at desc limit 20");
  const sets = await query(
    `select s.*, e.name, e.category, w.local_date
     from workout_sets s
     join exercises e on e.id = s.exercise_id
     join workouts w on w.id = s.workout_id
     order by w.local_date desc, s.set_index asc
     limit 200`,
  );
  const measurements = await query("select * from body_measurements order by local_date desc limit 24");
  const photos = await query("select id, local_date, caption, mime, created_at from progress_photos order by created_at desc limit 20");
  const prs = await query(
    `select e.name, max(s.weight_kg) as best_kg, max(s.reps) as best_reps
     from workout_sets s join exercises e on e.id = s.exercise_id
     group by e.name order by e.name`,
  );
  const { todaysPlan } = await import("./progression");
  const plan = await todaysPlan();
  const settings = await getSettings();
  const targets = await query(
    `select e.id, e.name, t.target_sets, t.target_reps, t.target_weight_kg
     from exercise_targets t join exercises e on e.id = t.exercise_id
     order by e.name`,
  );
  return { exercises, workouts, sets, measurements, photos, prs, plan, split: settings.trainingSplit, targets };
}

export async function saveWorkout(input: {
  title?: string;
  kind?: string;
  durationMinutes?: number;
  recoveryNotes?: string;
  painOrIllness?: boolean;
  completed?: boolean;
  sets?: Array<{ exerciseId: string; reps: number; weightKg: number; restSeconds?: number }>;
  localDate?: string;
}) {
  const profile = await getProfile();
  const date = input.localDate && /^\d{4}-\d{2}-\d{2}$/.test(input.localDate) ? input.localDate : localDate(profile.timezone);
  const rows = await query<{ id: string }>(
    `insert into workouts (local_date, kind, title, duration_minutes, recovery_notes, pain_or_illness, completed)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [
      date,
      input.kind || "planned",
      input.title || "Training",
      input.durationMinutes ?? null,
      input.recoveryNotes || "",
      Boolean(input.painOrIllness),
      Boolean(input.completed),
    ],
  );
  const workoutId = rows[0].id;
  let index = 1;
  for (const set of input.sets ?? []) {
    await query(
      `insert into workout_sets (workout_id, exercise_id, set_index, reps, weight_kg, rest_seconds)
       values ($1,$2,$3,$4,$5,$6)`,
      [workoutId, set.exerciseId, index, set.reps, set.weightKg, set.restSeconds ?? null],
    );
    index += 1;
  }
  return { id: workoutId };
}

export async function saveMeasurement(input: Record<string, unknown>) {
  const profile = await getProfile();
  await query(
    `insert into body_measurements (local_date, weight_kg, waist_cm, chest_cm, arms_cm, thighs_cm, body_fat_pct, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      localDate(profile.timezone),
      input.weightKg || null,
      input.waistCm || null,
      input.chestCm || null,
      input.armsCm || null,
      input.thighsCm || null,
      input.bodyFatPct || null,
      String(input.notes || ""),
    ],
  );
}

export async function savePhoto(mime: string, bytes: Buffer, caption: string) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
    throw Object.assign(new Error("Use a JPEG, PNG, or WebP photo."), { status: 400 });
  }
  if (bytes.length > 1_200_000) {
    throw Object.assign(new Error("Photo must be under 1.2 MB."), { status: 400 });
  }
  const profile = await getProfile();
  const rows = await query<{ id: string }>(
    "insert into progress_photos (local_date, mime, bytes, caption) values ($1,$2,$3,$4) returning id",
    [localDate(profile.timezone), mime, bytes, caption],
  );
  return rows[0];
}

export async function getPhoto(id: string) {
  const rows = await query<{ mime: string; bytes: Buffer }>("select mime, bytes from progress_photos where id = $1", [id]);
  return rows[0] ?? null;
}

export async function smokingView() {
  const profile = await getProfile();
  const settings = await getSettings();
  const date = localDate(profile.timezone);
  const logs = await query("select * from smoking_logs order by local_date desc limit 60");
  const cravings = await query("select * from craving_logs where kind = 'smoking' order by created_at desc limit 30");
  const plan = (await query("select * from nrt_plan where id = 1"))[0];
  const nrt = await query("select * from nrt_logs order by created_at desc limit 20");
  const streak = smokeFreeStreak(
    (logs as Array<{ local_date: string; cigarettes: number }>).map((row) => ({
      date: day(row.local_date),
      cigarettes: num(row.cigarettes),
    })),
    date,
  );
  const smoked = (logs as Array<{ cigarettes: number }>).reduce((sum, row) => sum + num(row.cigarettes), 0);
  const days = logs.length;
  const avoided = Math.max(0, days * settings.smokingBaseline - smoked);
  return {
    date,
    quitDate: settings.smokingQuitDate,
    weddingDate: settings.weddingDate,
    baseline: settings.smokingBaseline,
    logs,
    cravings,
    plan,
    nrt,
    streak,
    moneySavedPaise: avoided * settings.cigarettePricePaise,
    cigarettesAvoided: avoided,
  };
}

export async function logSmoking(input: { cigarettes: number; notes?: string; firstCigaretteAt?: string; nrtUsed?: boolean }) {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  if (!Number.isFinite(input.cigarettes) || input.cigarettes < 0) {
    throw Object.assign(new Error("Enter a cigarette count of zero or more."), { status: 400 });
  }
  await query(
    `insert into smoking_logs (local_date, cigarettes, first_cigarette_at, nrt_used, notes)
     values ($1,$2,$3,$4,$5)
     on conflict (local_date) do update set cigarettes = excluded.cigarettes,
       first_cigarette_at = excluded.first_cigarette_at, nrt_used = excluded.nrt_used, notes = excluded.notes`,
    [date, input.cigarettes, input.firstCigaretteAt || null, Boolean(input.nrtUsed), input.notes || ""],
  );
  const logs = await todayCommitments();
  const check = (logs.items as Array<{ slug: string; log_id: string }>).find((item) => item.slug === "smoke_check");
  if (check) {
    await setCommitmentStatus({
      logId: check.log_id,
      status: "completed",
      notes: `${input.cigarettes} cigarettes`,
      reason: "smoking log",
    });
  }
  if (input.cigarettes === 0) await closeDayChecks();
  return smokingView();
}

export async function saveNrtPlan(input: Record<string, unknown>) {
  await query(
    `update nrt_plan set stage = $1, product = $2, clinician_notes = $3, dependence_notes = $4, updated_at = now() where id = 1`,
    [Number(input.stage || 1), String(input.product || ""), String(input.clinicianNotes || ""), String(input.dependenceNotes || "")],
  );
}

export async function logNrt(product: string, doseNote: string) {
  await query("insert into nrt_logs (product, dose_note) values ($1,$2)", [product, doseNote]);
}

export async function cravingSos(input: {
  trigger: string;
  intensity: number;
  lastCigaretteAt?: string;
  emotion: string;
  nrtAvailable?: boolean;
  kind?: string;
}) {
  const history = await query<{ trigger: string; intervention: string; outcome: string }>(
    "select trigger, intervention, outcome from craving_logs order by created_at desc limit 12",
  );
  const plan = (await query<{ stage: number; product: string; clinician_notes: string }>(
    "select stage, product, clinician_notes from nrt_plan where id = 1",
  ))[0];
  const local = [
    `Intensity ${input.intensity}/10. Trigger: ${input.trigger || "unspecified"}.`,
    "Move away from the smoking spot, drink water, and delay the decision for ten minutes.",
    plan?.product
      ? `If your clinician plan says it is due, use ${plan.product}. Do not add a dose on your own.`
      : "No nicotine replacement plan is entered yet. Use water, a short walk, and an oral substitute such as amla goli if that is already your plan.",
    "A craving is a wave. Logging it honestly is the work.",
  ].join(" ");

  const ai = await completeChat({
    purpose: "craving_sos",
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: JSON.stringify({ input, recent: history, plan }),
      },
    ],
    local,
  });

  const rows = await query<{ id: string }>(
    `insert into craving_logs (kind, trigger, intensity, last_cigarette_at, emotion, nrt_available, intervention)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [
      input.kind || "smoking",
      input.trigger,
      input.intensity,
      input.lastCigaretteAt || null,
      input.emotion,
      input.nrtAvailable ?? null,
      ai.text,
    ],
  );
  return { id: rows[0].id, intervention: ai.text, model: ai.model, provider: ai.provider };
}

export async function cravingFollowUp(id: string, outcome: string, followUp: string) {
  await query("update craving_logs set outcome = $2, follow_up = $3 where id = $1", [id, outcome, followUp]);
}

export async function logBreathingCraving(input: {
  kind: "smoking" | "energy";
  trigger: string;
  note: string;
  intensity: number;
  resisted: boolean;
}) {
  const allowed = ["stress", "after a shift", "social", "boredom", "after a meal", "other"];
  if (!allowed.includes(input.trigger)) {
    throw Object.assign(new Error("Choose a trigger."), { status: 400 });
  }
  if (!Number.isFinite(input.intensity) || input.intensity < 1 || input.intensity > 10) {
    throw Object.assign(new Error("Intensity must be from 1 to 10."), { status: 400 });
  }
  const profile = await getProfile();
  const settings = await getSettings();
  const date = localDate(profile.timezone);
  const rows = await query<{ id: string }>(
    `insert into craving_logs (kind, trigger, intensity, note, resisted, breathing_completed, outcome, intervention)
     values ($1,$2,$3,$4,$5,true,$6,$7) returning id`,
    [
      input.kind,
      input.trigger,
      input.intensity,
      input.note || "",
      input.resisted,
      input.resisted ? "resisted" : "gave_in",
      "90-second breathing quest completed.",
    ],
  );
  let xp = 0;
  if (input.resisted) {
    xp = settings.cravingXp || 15;
    await addXp(xp, "Rode out a craving", "craving", rows[0].id, date);
  }
  const { evaluateTitles } = await import("./titles");
  const unlocked = await evaluateTitles();
  return { id: rows[0].id, xp, resisted: input.resisted, unlocked };
}

export async function energyView() {
  const profile = await getProfile();
  const settings = await getSettings();
  const logs = await query("select * from caffeine_logs order by consumed_at desc limit 60");
  const today = localDate(profile.timezone);
  const todayDrinks = (logs as Array<{ local_date: string; kind: string }>).filter(
    (row) => day(row.local_date) === today && row.kind === "energy_drink",
  );
  return {
    quitDate: settings.energyQuitDate,
    logs,
    todayCount: todayDrinks.length,
    education:
      "If caffeine intake is substantial, a gradual taper is usually kinder than an abrupt stop. Headache, low mood, and fatigue during withdrawal are physiological, not laziness. Seek medical care for severe symptoms.",
  };
}

export async function logCaffeine(input: Record<string, unknown>) {
  const profile = await getProfile();
  await query(
    `insert into caffeine_logs (local_date, kind, brand, serving, caffeine_mg, trigger, craving, money_paise, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      localDate(profile.timezone),
      String(input.kind || "energy_drink"),
      String(input.brand || ""),
      String(input.serving || ""),
      input.caffeineMg ? Number(input.caffeineMg) : null,
      String(input.trigger || ""),
      input.craving ? Number(input.craving) : null,
      Math.round(Number(input.rupees || 0) * 100),
      String(input.notes || ""),
    ],
  );
  return energyView();
}

export async function studyView() {
  const topics = await query("select * from study_topics order by created_at desc");
  const sessions = await query("select * from study_sessions order by created_at desc limit 40");
  return { topics, sessions };
}

export async function saveTopic(subject: string, topic: string) {
  await query("insert into study_topics (subject, topic) values ($1,$2)", [subject, topic]);
}

export async function saveStudySession(input: Record<string, unknown>) {
  const profile = await getProfile();
  await query(
    `insert into study_sessions (local_date, subject, topic, minutes, notes, active_recall, quiz_score, quality, completed)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      localDate(profile.timezone),
      String(input.subject || ""),
      String(input.topic || ""),
      Number(input.minutes || 0),
      String(input.notes || ""),
      Boolean(input.activeRecall),
      input.quizScore === "" || input.quizScore == null ? null : Number(input.quizScore),
      input.quality ? Number(input.quality) : null,
      Boolean(input.completed),
    ],
  );
  return studyView();
}

export async function studyAid(kind: string) {
  const sessions = await query("select subject, topic, notes, quiz_score from study_sessions order by created_at desc limit 8");
  const local = {
    revision: "Revise the last topic you logged. Close the notes and write what you remember, then check.",
    flashcards: "Make five questions from your latest notes. Answer them without looking.",
    questions: "Write three practice questions on the last topic. Mark any clinical claim you cannot verify.",
  }[kind] || "Review the latest session notes.";
  const ai = await completeChat({
    purpose: `study_${kind}`,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Create a ${kind} aid from these sessions. Do not invent medical facts.\n${JSON.stringify(sessions)}` },
    ],
    local,
  });
  return ai;
}

const STAGES = ["IDEA", "APPROVED", "SCRIPT", "RECORDING", "EDITING", "READY", "PUBLISHED"];

export async function contentView() {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  const week = weekStart(date, profile.timezone);
  const items = await query("select * from content_items order by updated_at desc");
  const published = await query<{ count: string }>(
    `select count(*)::text as count from content_items where stage = 'PUBLISHED' and publication_date >= $1`,
    [week],
  );
  return { items, stages: STAGES, publishedWeek: num(published[0]?.count), week };
}

export async function saveContent(input: Record<string, unknown>) {
  if (input.id) {
    await query(
      `update content_items set topic=$2, platform=$3, stage=$4, script=$5, hook=$6, recording_date=$7,
        publication_date=$8, link=$9, metrics=$10, notes=$11, updated_at=now() where id=$1`,
      [
        input.id,
        input.topic,
        input.platform || "",
        input.stage || "IDEA",
        input.script || "",
        input.hook || "",
        input.recordingDate || null,
        input.publicationDate || null,
        input.link || "",
        input.metrics || "",
        input.notes || "",
      ],
    );
    return { id: input.id };
  }
  const rows = await query<{ id: string }>(
    `insert into content_items (topic, platform, stage, script, hook, notes)
     values ($1,$2,'IDEA',$3,$4,$5) returning id`,
    [String(input.topic || ""), String(input.platform || ""), String(input.script || ""), String(input.hook || ""), String(input.notes || "")],
  );
  return rows[0];
}

export async function moveContent(id: string, stage: string, link: string, confirmed: boolean) {
  if (!STAGES.includes(stage)) throw Object.assign(new Error("Unknown stage."), { status: 400 });
  const profile = await getProfile();
  if (stage === "PUBLISHED" && !link.trim() && !confirmed) {
    throw Object.assign(new Error("Publication needs a link or your manual confirmation."), { status: 400 });
  }
  await query(
    `update content_items set stage=$2, link=coalesce(nullif($3,''), link),
      publication_date = case when $2 = 'PUBLISHED' then coalesce(publication_date, $4::date) else publication_date end,
      updated_at=now() where id=$1`,
    [id, stage, link, localDate(profile.timezone)],
  );
  let reward = null;
  if (stage === "PUBLISHED") {
    reward = await awardEarning({
      tz: profile.timezone,
      ruleKey: "video",
      sourceType: "video",
      sourceId: id,
      description: "Published a video",
    });
  }
  return { ok: true, reward };
}

export async function sadhanaView() {
  const profile = await getProfile();
  const settings = await getSettings();
  const logs = await query("select * from sadhana_logs order by local_date desc limit 62");
  const month = monthKey(localDate(profile.timezone));
  const monthLogs = (logs as Array<{ local_date: string; completed: boolean }>).filter((row) => day(row.local_date).startsWith(month));
  const done = monthLogs.filter((row) => row.completed).length;
  return {
    target: settings.sadhanaTargetMinutes,
    minimum: settings.sadhanaMinimumMinutes,
    logs,
    monthDone: done,
    monthLogged: monthLogs.length,
    streak: await streakOf("sadhana"),
  };
}

export async function logSadhana(minutes: number, notes: string, minimumOnly: boolean) {
  const profile = await getProfile();
  const settings = await getSettings();
  const date = localDate(profile.timezone);
  if (minutes < 1) throw Object.assign(new Error("Enter the minutes you actually practised."), { status: 400 });
  await ensureDay(date);
  await query(
    `insert into sadhana_logs (local_date, minutes, completed, minimum_only, notes)
     values ($1,$2,$3,$4,$5)
     on conflict (local_date) do update set minutes=excluded.minutes, completed=excluded.completed,
       minimum_only=excluded.minimum_only, notes=excluded.notes`,
    [date, minutes, minutes >= settings.sadhanaMinimumMinutes, minimumOnly, notes],
  );
  const logs = await todayCommitments();
  const item = (logs.items as Array<{ slug: string; log_id: string }>).find((row) => row.slug === "sadhana");
  if (item && minutes >= settings.sadhanaMinimumMinutes) {
    return setCommitmentStatus({
      logId: item.log_id,
      status: minutes >= settings.sadhanaTargetMinutes ? "completed" : "partially_completed",
      minutes,
      notes,
      reason: "sadhana log",
    });
  }
  return { ok: true, reward: null };
}

export async function socialView() {
  const missions = await query("select * from social_missions order by level, created_at");
  const sessions = await query("select * from speaking_sessions order by created_at desc limit 20");
  const notes = await query("select * from social_notes order by created_at desc limit 20");
  return { missions, sessions, notes };
}

export async function completeSocial(id: string, reflection: string) {
  await query(
    "update social_missions set status='completed', reflection=$2, completed_at=now() where id=$1",
    [id, reflection],
  );
}

export async function saveSpeaking(input: { minutes: number; transcript: string }) {
  const profile = await getProfile();
  const words = input.transcript.trim() ? input.transcript.trim().split(/\s+/) : [];
  const fillers = words.filter((word) => /^(um|uh|like|actually|basically)$/i.test(word)).length;
  const pace = input.minutes > 0 ? Math.round(words.length / input.minutes) : 0;
  const feedback = input.transcript
    ? `Transcript only. About ${words.length} words, roughly ${pace} words per minute, ${fillers} filler words. This does not measure pitch, tone, or vocal quality.`
    : "No transcript. Playback and a written reflection are still useful. Acoustic quality was not measured.";
  await query(
    `insert into speaking_sessions (local_date, minutes, transcript, feedback, pace_note, filler_count)
     values ($1,$2,$3,$4,$5,$6)`,
    [localDate(profile.timezone), input.minutes, input.transcript, feedback, `${pace} wpm`, fillers],
  );
  return { feedback };
}

export async function saveSocialNote(kind: string, body: string) {
  await query("insert into social_notes (kind, body) values ($1,$2)", [kind, body]);
}

export async function conversationReply(scenario: string, history: Array<{ role: string; content: string }>) {
  const local = "Stay with the other person. Ask one open question, then wait. You do not need a perfect line.";
  return completeChat({
    purpose: "conversation",
    messages: [
      {
        role: "system",
        content: `${SYSTEM_PROMPT}\nYou are a conversation partner for practice. Scenario: ${scenario}. Be realistic, not theatrical. Never teach manipulative dating tactics.`,
      },
      ...history.map((item) => ({
        role: item.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: item.content,
      })),
    ],
    local,
  });
}

async function coachContext(question: string) {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  const q = question.toLowerCase();
  const memory = await query("select kind, content from ai_memory order by updated_at desc limit 8");
  const context: Record<string, unknown> = { date, memory };
  if (/smok|cigar|crav/.test(q)) {
    context.smoking = await query("select local_date, cigarettes from smoking_logs order by local_date desc limit 14");
    context.cravings = await query("select trigger, intensity, emotion, outcome from craving_logs order by created_at desc limit 10");
  } else if (/gym|train|fitness|weight/.test(q)) {
    context.gym = await query(
      `select l.local_date, l.status from commitment_logs l join commitments c on c.id = l.commitment_id
       where c.slug='gym' order by l.local_date desc limit 21`,
    );
    context.shifts = await query("select local_date, shift_type, extended_duty, fatigue from shifts order by local_date desc limit 10");
  } else if (/spend|money|earn|balance/.test(q)) {
    context.balance = await getBalance(profile.timezone);
    context.ledger = await query("select kind, amount_paise, category, local_date from ledger order by created_at desc limit 15");
  } else if (/study|learn/.test(q)) {
    context.study = await query("select local_date, minutes, topic, active_recall, quiz_score from study_sessions order by created_at desc limit 12");
  } else {
    context.today = await todayCommitments();
    context.shift = await query("select shift_type, fatigue, extended_duty, available_minutes from shifts where local_date=$1", [date]);
  }
  return context;
}

export async function coachAsk(question: string, conversationId?: string) {
  if (!question.trim()) throw Object.assign(new Error("Ask a question."), { status: 400 });
  let id = conversationId;
  if (!id) {
    const created = await query<{ id: string }>("insert into ai_conversations (kind) values ('coach') returning id");
    id = created[0].id;
  }
  await query("insert into ai_messages (conversation_id, role, content) values ($1,'user',$2)", [id, question]);
  const context = await coachContext(question);
  const dash = await dashboard();
  const local = `${dash.message} Records used: ${JSON.stringify(context).slice(0, 700)} No OpenRouter key is configured, so this reply is from local rules, not a live model.`;
  const ai = await completeChat({
    purpose: "coach",
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Question: ${question}\nRelevant records:\n${JSON.stringify(context)}` },
    ],
    local,
  });
  await query("insert into ai_messages (conversation_id, role, content, model) values ($1,'assistant',$2,$3)", [
    id,
    ai.text,
    ai.model,
  ]);
  return { conversationId: id, reply: ai.text, model: ai.model, provider: ai.provider };
}

export async function coachHistory() {
  const conversation = await query<{ id: string }>(
    "select id from ai_conversations where kind='coach' order by created_at desc limit 1",
  );
  if (!conversation[0]) return { conversationId: null, messages: [] };
  const messages = await query(
    "select role, content, model, created_at from ai_messages where conversation_id=$1 order by created_at asc",
    [conversation[0].id],
  );
  return { conversationId: conversation[0].id, messages };
}

const reviewSchema = z.object({
  overall: z.string(),
  sections: z.array(z.object({ title: z.string(), finding: z.string() })),
  distinctions: z.object({
    failures: z.array(z.string()),
    disruptions: z.array(z.string()),
    partial: z.array(z.string()),
    progress: z.array(z.string()),
  }),
  priorities: z.array(z.string()).max(3),
});

export async function weeklyReview(force = false, week?: string) {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  const start = week ?? weekStart(date, profile.timezone);
  const existing = await query("select * from weekly_reviews where week_start=$1", [start]);
  if (existing[0] && !force) {
    const { generateProgression } = await import("./progression");
    await generateProgression(start);
    return existing[0];
  }

  const logs = await query(
    `select c.name, c.category, l.local_date, l.status from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where l.local_date >= $1 and l.local_date <= $2`,
    [start, addDays(start, 6)],
  );
  const shifts = await query("select local_date, shift_type, extended_duty, critical_interruption from shifts where local_date >= $1", [start]);
  const balance = await getBalance(profile.timezone);
  const local = {
    overall: "This report uses only logged records. Missing logs are missing, not assumed success.",
    sections: [
      { title: "Consistency", finding: `${logs.length} commitment records this week.` },
      { title: "Finance", finding: `Earned ${balance.earnedPaise / 100} rupees, spent ${balance.spentPaise / 100}.` },
    ],
    distinctions: {
      failures: [],
      disruptions: (shifts as Array<{ extended_duty: boolean; critical_interruption: boolean; local_date: string }>)
        .filter((shift) => shift.extended_duty || shift.critical_interruption)
        .map((shift) => `Shift disruption on ${day(shift.local_date)}`),
      partial: [],
      progress: [],
    },
    priorities: [
      "Close today's open commitments before adding new ones.",
      "Log smoking and energy drinks honestly, including zero days.",
      "Judge recovery from logged sleep, energy, and fatigue, not from the shift itself.",
    ],
  };

  const weekEnd = addDays(start, 6);
  const cravings = await query<{ trigger: string; resisted: boolean | null; kind: string }>(
    "select trigger, resisted, kind from craving_logs where created_at >= $1::date and created_at < ($2::date + interval '1 day')",
    [start, weekEnd],
  );
  const resisted = cravings.filter((row) => row.resisted).length;
  const xpRows = await query<{ total: string }>(
    "select coalesce(sum(amount),0)::text as total from xp_events where local_date between $1 and $2",
    [start, weekEnd],
  );
  const completed = (logs as Array<{ status: string; name: string }>).filter((row) => row.status === "completed" || row.status === "partially_completed");
  const missed = (logs as Array<{ status: string; name: string }>).filter((row) => row.status === "missed");
  const level = levelFromXp(await totalXp());
  const newTitles = await query<{ name: string }>(
    "select name from titles where unlocked_at >= $1::date and unlocked_at < ($2::date + interval '1 day')",
    [start, weekEnd],
  );
  local.sections = [
    { title: "Quests", finding: `${completed.length} completed, ${missed.length} missed, from ${logs.length} records.` },
    { title: "XP and level", finding: `${xpRows[0]?.total ?? 0} XP this week. Current level ${level.level}.` },
    { title: "Cravings", finding: `${cravings.length} logged. Resisted ${resisted}. Rate ${resistedRate(resisted, cravings.length)}%.` },
    { title: "Rewards", finding: `Earned ₹${balance.earnedPaise / 100}. Spent ₹${balance.spentPaise / 100}. Available ₹${balance.availablePaise / 100}.` },
    { title: "Titles", finding: newTitles.length ? newTitles.map((row) => row.name).join(", ") : "No new titles this week." },
  ];
  local.overall = `Week of ${start}. ${completed.length} quests completed. Craving resistance ${resistedRate(resisted, cravings.length)}%. Earned ₹${balance.earnedPaise / 100}, spent ₹${balance.spentPaise / 100}.`;

  const ai = await completeJson({
    purpose: "weekly_review",
    schema: reviewSchema,
    local,
    messages: [
      { role: "system", content: `${SYSTEM_PROMPT}\nReturn JSON only with keys overall, sections, distinctions, priorities. priorities must contain at most 3 items. Cover stat changes, XP and level, quests completed and missed, craving summary, spending versus earned rewards, wins, and next week's focus. Do not manufacture improvement.` },
      { role: "user", content: JSON.stringify({ logs, shifts, balance, cravings, level, newTitles, xp: xpRows[0]?.total }) },
    ],
  });

  await query(
    `insert into weekly_reviews (week_start, report, model)
     values ($1,$2::jsonb,$3)
     on conflict (week_start) do update set report=excluded.report, model=excluded.model, created_at=now()`,
    [start, JSON.stringify(ai.data), ai.model],
  );
  const { generateProgression } = await import("./progression");
  const progression = await generateProgression(start);
  const raises = progression.suggestions.filter((row) => row.action === "raise" && row.status === "pending").length;
  const report = {
    ...ai.data,
    sections: [
      ...(ai.data.sections ?? []),
      {
        title: "Progression",
        finding: raises
          ? `${raises} target${raises === 1 ? "" : "s"} stayed met long enough to consider a one-step increase. Sadhana is excluded. Nothing changes until you accept.`
          : "No target increase is waiting. Holds and deloads stay on the current plan unless you accept a change.",
      },
    ],
  };
  await query("update weekly_reviews set report = $2::jsonb where week_start = $1", [start, JSON.stringify(report)]);
  return { week_start: start, report, model: ai.model };
}

export async function markWeeklyReviewed() {
  const profile = await getProfile();
  const start = weekStart(localDate(profile.timezone), profile.timezone);
  return awardEarning({
    tz: profile.timezone,
    ruleKey: "weekly_review",
    sourceType: "weekly_review",
    sourceId: start,
    description: "Completed weekly review",
  });
}

export async function analyticsView() {
  const profile = await getProfile();
  const settings = await getSettings();
  const date = localDate(profile.timezone);
  const month = monthKey(date);
  const prev = monthKey(addDays(`${month}-01`, -1));
  const gymNow = await countCompleted("gym", `${month}-01`, date);
  const gymPrev = await countCompleted("gym", `${prev}-01`, addDays(`${month}-01`, -1));
  const studyNow = await sumStudy(`${month}-01`, date);
  const studyPrev = await sumStudy(`${prev}-01`, addDays(`${month}-01`, -1));
  const videosNow = await countPublished(`${month}-01`, date);
  const videosPrev = await countPublished(`${prev}-01`, addDays(`${month}-01`, -1));
  const smokeNow = await avgCigs(`${month}-01`, date);
  const smokePrev = await avgCigs(`${prev}-01`, addDays(`${month}-01`, -1));
  const energyNow = await countEnergy(`${month}-01`, date);
  const energyPrev = await countEnergy(`${prev}-01`, addDays(`${month}-01`, -1));
  const vocalNow = await countVocal(`${month}-01`, date);
  const vocalPrev = await countVocal(`${prev}-01`, addDays(`${month}-01`, -1));
  const socialNow = await countSocial(`${month}-01`, date);
  const socialPrev = await countSocial(`${prev}-01`, addDays(`${month}-01`, -1));

  return {
    month,
    previousMonth: prev,
    metrics: [
      { key: "gym", label: "Gym sessions", current: gymNow, previous: gymPrev, ...improvementTarget(gymNow, gymPrev, gymNow >= settings.gymTargetPerWeek * 4) },
      { key: "study", label: "Study minutes", current: studyNow, previous: studyPrev, ...improvementTarget(studyNow, studyPrev, false) },
      { key: "content", label: "Published videos", current: videosNow, previous: videosPrev, ...improvementTarget(videosNow, videosPrev, false) },
      { key: "smoking", label: "Average cigarettes", current: smokeNow, previous: smokePrev, target: 0, note: smokeNow === 0 ? "Zero is the goal. Do not chase a percentage below zero." : "Reduction toward the quit date, not a forced 10% if already near zero." },
      { key: "energy", label: "Energy drinks", current: energyNow, previous: energyPrev, target: 0, note: energyNow === 0 ? "Hold zero." : "Reduce toward zero by the quit date." },
      { key: "vocal", label: "Vocal sessions", current: vocalNow, previous: vocalPrev, ...improvementTarget(vocalNow, vocalPrev, false) },
      { key: "social", label: "Social missions", current: socialNow, previous: socialPrev, ...improvementTarget(socialNow, socialPrev, false) },
    ],
    sadhanaNote: "Sadhana has no monthly improvement target. Consistency is the measure.",
    cravings: await cravingAnalytics(),
  };
}

async function cravingAnalytics() {
  const profile = await getProfile();
  const rows = await query<{ trigger: string; resisted: boolean | null; created_at: string; kind: string }>(
    "select trigger, resisted, created_at, kind from craving_logs order by created_at desc limit 200",
  );
  const triggers: Record<string, number> = {};
  const hours: Record<string, number> = {};
  let resisted = 0;
  for (const row of rows) {
    triggers[row.trigger || "unspecified"] = (triggers[row.trigger || "unspecified"] ?? 0) + 1;
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", { timeZone: profile.timezone, hour: "2-digit", hourCycle: "h23" }).format(new Date(row.created_at)),
    );
    const bucket = hourBucket(hour);
    hours[bucket] = (hours[bucket] ?? 0) + 1;
    if (row.resisted) resisted += 1;
  }
  return {
    total: rows.length,
    resisted,
    resistedRate: resistedRate(resisted, rows.length),
    triggers,
    timesOfDay: hours,
  };
}

export async function reviewHistory() {
  return query("select week_start, report, model, created_at from weekly_reviews order by week_start desc");
}

async function countCompleted(slug: string, from: string, to: string) {
  const rows = await query<{ count: string }>(
    `select count(*)::text as count from commitment_logs l join commitments c on c.id=l.commitment_id
     where c.slug=$1 and l.status in ('completed','partially_completed') and l.local_date between $2 and $3`,
    [slug, from, to],
  );
  return num(rows[0]?.count);
}
async function sumStudy(from: string, to: string) {
  const rows = await query<{ total: string }>(
    "select coalesce(sum(minutes),0)::text as total from study_sessions where local_date between $1 and $2",
    [from, to],
  );
  return num(rows[0]?.total);
}
async function countPublished(from: string, to: string) {
  const rows = await query<{ count: string }>(
    "select count(*)::text as count from content_items where stage='PUBLISHED' and publication_date between $1 and $2",
    [from, to],
  );
  return num(rows[0]?.count);
}
async function avgCigs(from: string, to: string) {
  const rows = await query<{ avg: string }>(
    "select coalesce(avg(cigarettes),0)::text as avg from smoking_logs where local_date between $1 and $2",
    [from, to],
  );
  return Math.round(num(rows[0]?.avg) * 10) / 10;
}
async function countEnergy(from: string, to: string) {
  const rows = await query<{ count: string }>(
    "select count(*)::text as count from caffeine_logs where kind='energy_drink' and local_date between $1 and $2",
    [from, to],
  );
  return num(rows[0]?.count);
}
async function countVocal(from: string, to: string) {
  const rows = await query<{ count: string }>(
    "select count(*)::text as count from speaking_sessions where local_date between $1 and $2",
    [from, to],
  );
  return num(rows[0]?.count);
}
async function countSocial(from: string, to: string) {
  const rows = await query<{ count: string }>(
    "select count(*)::text as count from social_missions where status='completed' and completed_at::date between $1 and $2",
    [from, to],
  );
  return num(rows[0]?.count);
}

export async function settingsView() {
  const profile = await getProfile();
  const settings = await getSettings();
  const rules = await query("select key, label, amount_paise, xp, active from earning_rules order by label");
  const commitments = await query("select id, slug, name, target_minutes, minimum_minutes, xp_reward, money_reward_paise, weekdays, active from commitments order by priority");
  return { profile, settings, rules, commitments };
}

export async function updateSettings(input: {
  profile?: { name?: string; displayName?: string; job?: string; timezone?: string };
  settings?: Partial<AppSettings>;
  rules?: Array<{ key: string; amountPaise: number; xp: number }>;
}) {
  if (input.profile) {
    await query(
      `update profile set name=coalesce($1,name), display_name=coalesce($2,display_name),
        job=coalesce($3,job), timezone=coalesce($4,timezone), updated_at=now() where id=1`,
      [input.profile.name ?? null, input.profile.displayName ?? null, input.profile.job ?? null, input.profile.timezone ?? null],
    );
  }
  if (input.settings) {
    const next = await saveSettings(input.settings);
    if (input.settings.gymWeekdays) {
      await query("update commitments set weekdays=$1, updated_at=now() where slug='gym'", [input.settings.gymWeekdays]);
    }
    if (input.settings.studyTargetMinutes) {
      await query("update commitments set target_minutes=$1 where slug='study'", [input.settings.studyTargetMinutes]);
    }
    if (input.settings.sadhanaTargetMinutes || input.settings.sadhanaMinimumMinutes) {
      await query("update commitments set target_minutes=$1, minimum_minutes=$2 where slug='sadhana'", [
        next.sadhanaTargetMinutes,
        next.sadhanaMinimumMinutes,
      ]);
    }
  }
  if (input.rules) {
    for (const rule of input.rules) {
      await query("update earning_rules set amount_paise=$2, xp=$3 where key=$1", [rule.key, rule.amountPaise, rule.xp]);
      await query("update commitments set money_reward_paise=$2, xp_reward=$3 where reward_rule=$1", [
        rule.key,
        rule.amountPaise,
        rule.xp,
      ]);
    }
  }
  await query("insert into audit_logs (action, detail) values ('settings', $1::jsonb)", [JSON.stringify(input)]);
  return settingsView();
}

export async function completeOnboarding(input: {
  name?: string;
  displayName?: string;
  settings?: Partial<AppSettings>;
}) {
  await updateSettings({
    profile: {
      name: input.name || "Kenil",
      displayName: input.displayName || "Dr. Kenil Shah",
      job: "ICU Physician",
      timezone: "Asia/Kolkata",
    },
    settings: input.settings,
  });
  await query("update profile set onboarded=true, updated_at=now() where id=1");
  await ensureDay();
  await query("insert into audit_logs (action, detail) values ('onboarding', $1::jsonb)", [JSON.stringify(input)]);
  return dashboard();
}

export async function exportData() {
  const tables = [
    "profile",
    "settings",
    "commitments",
    "commitment_logs",
    "commitment_audit",
    "shifts",
    "ledger",
    "missions",
    "workouts",
    "workout_sets",
    "body_measurements",
    "smoking_logs",
    "craving_logs",
    "caffeine_logs",
    "study_sessions",
    "content_items",
    "sadhana_logs",
    "speaking_sessions",
    "social_missions",
    "weekly_reviews",
    "xp_events",
    "audit_logs",
  ];
  const dump: Record<string, unknown> = { exportedAt: new Date().toISOString() };
  for (const table of tables) {
    dump[table] = await query(`select * from ${table}`);
  }
  return dump;
}

export async function resetSettingsOnly() {
  const { DEFAULT_SETTINGS } = await import("./settings");
  await saveSettings(DEFAULT_SETTINGS);
  await query("insert into audit_logs (action, detail) values ('reset_settings', '{}'::jsonb)");
  return settingsView();
}

export async function spend(input: { rupees: number; category: string; description: string; essential: boolean }) {
  const profile = await getProfile();
  return recordExpense({
    tz: profile.timezone,
    amountPaise: Math.round(Number(input.rupees) * 100),
    category: input.category,
    description: input.description,
    essential: input.essential,
  });
}

export async function historyAudit(logId: string) {
  return query("select * from commitment_audit where log_id=$1 order by created_at asc", [logId]);
}
