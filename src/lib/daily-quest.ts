import { query } from "./db";
import { canUseRestDay, shouldEnterPenalty } from "./rules";
import { getProfile, getSettings } from "./settings";
import { localDate, monthKey, weekdayIndex, zonedDate } from "./time";
import { sendPush } from "./push";

const DONE = new Set(["completed", "partially_completed", "excused"]);

export async function walletLocked() {
  const state = await evaluateDailyQuest();
  return state.status === "penalty";
}

export async function evaluateDailyQuest(date?: string) {
  const profile = await getProfile();
  const settings = await getSettings();
  const local = date ?? localDate(profile.timezone);
  const { syncSmokingDay } = await import("./cigarettes");
  await syncSmokingDay(local);
  const { questDeadlineFor, resolvedDay } = await import("./schedule");
  const deadlineHhmm = await questDeadlineFor(local, profile.timezone);
  const deadline = zonedDate(local, deadlineHhmm || settings.dailyQuestDeadline || "23:59", profile.timezone);
  const dayPlan = await resolvedDay(local, profile.timezone);

  await query(
    `insert into daily_quest_days (local_date, deadline_at, recovery_title)
     values ($1,$2,$3)
     on conflict (local_date) do update set deadline_at = excluded.deadline_at`,
    [local, deadline.toISOString(), settings.recoveryQuest],
  );

  const day = (
    await query<{
      local_date: string;
      status: string;
      rest_day: boolean;
      recovery_title: string;
      recovery_done: boolean;
      penalty_started_at: string | null;
    }>("select * from daily_quest_days where local_date = $1", [local])
  )[0];

  const weekday = weekdayIndex(local, profile.timezone);
  const gymRequired = Boolean(dayPlan.gymStart) && !dayPlan.gymOptional;
  const hospitalTraining = !gymRequired && Boolean(dayPlan.tubeStart);
  const configured = [...settings.dailyQuestItems];
  if ((weekday === 0 || weekday === 6) && !configured.some((item) => item.commitmentSlug === "content")) {
    configured.push({ slug: "content", label: "Content or reading", commitmentSlug: "content" });
  }
  const items = await questItems(
    local,
    profile.timezone,
    gymRequired || hospitalTraining ? [weekday] : [],
    configured,
    settings.dailyQuestStrict,
    settings.studyTargetMinutes,
    gymRequired ? "Gym or tube session" : "06:00 tube workout",
  );
  const complete = items.length > 0 && items.every((item) => item.done);
  const shift = (
    await query<{ extended_duty: boolean; critical_interruption: boolean }>(
      "select extended_duty, critical_interruption from shifts where local_date = $1 order by created_at desc limit 1",
      [local],
    )
  )[0];
  const protectedShift = Boolean(settings.emergencyMode || shift?.critical_interruption);
  const pastDeadline = Date.now() > deadline.getTime();

  let status = day.status;
  if (day.rest_day) status = "rest";
  else if (complete) status = day.status === "penalty" && !day.recovery_done ? "penalty" : "complete";
  else if (day.status === "penalty" && day.recovery_done) status = "recovered";
  else if (
    shouldEnterPenalty({
      pastDeadline,
      complete,
      restDay: day.rest_day,
      protectedShift,
    })
  ) {
    status = "penalty";
  } else if (status === "penalty" && !pastDeadline && !complete) {
    status = "open";
  } else if (status !== "penalty") {
    status = "open";
  }

  if (status !== day.status) {
    await query(
      `update daily_quest_days
       set status = $2,
           penalty_started_at = case when $2 = 'penalty' and penalty_started_at is null then now() else penalty_started_at end,
           recovery_title = $3
       where local_date = $1`,
      [local, status, settings.recoveryQuest],
    );
  }

  const used = await query<{ count: string }>(
    "select count(*)::text as count from daily_quest_days where rest_day = true and to_char(local_date, 'YYYY-MM') = $1",
    [monthKey(local)],
  );

  return {
    date: local,
    status,
    deadline: deadline.toISOString(),
    items,
    complete,
    restDay: day.rest_day,
    recoveryTitle: settings.recoveryQuest,
    recoveryDone: day.recovery_done,
    walletLocked: status === "penalty",
    restDaysUsed: Number(used[0]?.count ?? 0),
    restDayLimit: settings.restDayLimitPerMonth,
    protectedShift,
    deadlineLabel: deadlineHhmm,
    gymWindow: dayPlan.gymStart && dayPlan.gymEnd ? `${dayPlan.gymStart}–${dayPlan.gymEnd}` : null,
    gymOptional: dayPlan.gymOptional,
  };
}

async function questItems(
  local: string,
  timezone: string,
  gymWeekdays: number[],
  configured: Array<{ slug: string; label: string; commitmentSlug: string }>,
  strict = false,
  studyTarget = 45,
  gymLabel = "Planned gym session",
) {
  const items = [...configured];
  if (gymWeekdays.includes(weekdayIndex(local, timezone))) {
    items.push({ slug: "gym", label: gymLabel || "Planned gym session", commitmentSlug: "gym" });
  }
  const logs = await query<{ slug: string; status: string }>(
    `select c.slug, l.status from commitment_logs l
     join commitments c on c.id = l.commitment_id
     where l.local_date = $1`,
    [local],
  );
  const map = new Map(logs.map((row) => [row.slug, row.status]));
  let studyMinutes = 0;
  if (strict) {
    const study = await query<{ minutes: string }>(
      "select coalesce(sum(minutes),0)::text as minutes from study_sessions where local_date = $1",
      [local],
    );
    studyMinutes = Number(study[0]?.minutes ?? 0);
  }
  return items.map((item) => {
    const status = map.get(item.commitmentSlug) ?? "pending";
    let done = DONE.has(status);
    if (strict && item.commitmentSlug === "study") done = done && studyMinutes >= studyTarget;
    return { ...item, status, done };
  });
}

export async function useRestDay(reason: string) {
  const profile = await getProfile();
  const settings = await getSettings();
  const local = localDate(profile.timezone);
  const state = await evaluateDailyQuest(local);
  if (state.restDay) return state;
  if (!canUseRestDay(state.restDaysUsed, settings.restDayLimitPerMonth)) {
    throw Object.assign(new Error("Rest-day passes for this month are used up."), { status: 400 });
  }
  await query(
    `update daily_quest_days set rest_day = true, rest_reason = $2, status = 'rest' where local_date = $1`,
    [local, reason || "Recovery"],
  );
  return evaluateDailyQuest(local);
}

export async function completeRecovery(note: string) {
  const profile = await getProfile();
  const local = localDate(profile.timezone);
  const state = await evaluateDailyQuest(local);
  if (state.status !== "penalty") {
    throw Object.assign(new Error("No penalty zone is active."), { status: 400 });
  }
  if (!note.trim()) {
    throw Object.assign(new Error("Log what you did for the recovery quest."), { status: 400 });
  }
  await query(
    `update daily_quest_days
     set recovery_done = true, status = 'recovered', penalty_cleared_at = now()
     where local_date = $1`,
    [local],
  );
  await query("insert into audit_logs (action, detail) values ('recovery', $1::jsonb)", [
    JSON.stringify({ date: local, note }),
  ]);
  return evaluateDailyQuest(local);
}

async function emit(kind: string, date: string, title: string, body: string, url: string) {
  const inserted = await query<{ id: string }>(
    `insert into system_events (kind, local_date, title, body, sent_at)
     values ($1,$2,$3,$4, now())
     on conflict (kind, local_date) do nothing
     returning id`,
    [kind, date, title, body],
  );
  if (inserted.length === 0) return false;
  await query(
    `insert into notifications (local_date, level, title, body, scheduled_for, sent_at)
     values ($1, 3, $2, $3, now(), now())`,
    [date, title, body],
  );
  await sendPush({ title, body, url, tag: `lifeos-${kind}-${date}` });
  return true;
}

export async function notifyDailyQuest(date?: string) {
  const profile = await getProfile();
  const settings = await getSettings();
  const local = date ?? localDate(profile.timezone);
  const state = await evaluateDailyQuest(local);
  if (settings.notificationPaused) return;
  const now = new Date();
  const { canSendNow } = await import("./notify");
  if (!(await canSendNow())) return;

  const { resolvedDay } = await import("./schedule");
  const dayPlan = await resolvedDay(local, profile.timezone);
  const today = localDate(profile.timezone);
  const morning = zonedDate(local, dayPlan.questOpen || settings.dailyQuestMorning || "07:30", profile.timezone);
  const deadline = new Date(state.deadline);
  const reminderAt = new Date(deadline.getTime() - settings.dailyQuestReminderMinutes * 60_000);
  const deadlineLabel = state.deadlineLabel || dayPlan.questDeadline;

  if (now >= morning && state.status === "open") {
    const list = state.items.map((item) => item.label).join(", ");
    await emit("daily_morning", local, "QUEST", `Daily quest: ${list}. Finish before ${deadlineLabel}.`, "/quests");
  }
  if (local === today && now >= reminderAt && now < deadline && state.status === "open" && !state.complete) {
    await emit(
      "daily_reminder",
      local,
      "QUEST",
      `Daily quest deadline is ${deadlineLabel}. Unfinished items lock the spending wallet.`,
      "/quests",
    );
  }
  if (state.status === "penalty") {
    await emit(
      "penalty_start",
      local,
      "PENALTY ZONE",
      `Daily quest incomplete. Spending is locked. Recovery: ${state.recoveryTitle}`,
      "/quests",
    );
  }
  if (state.status === "recovered") {
    await emit("penalty_end", local, "NOTIFICATION", "Recovery quest complete. The spending wallet is unlocked.", "/economy");
  }
}
