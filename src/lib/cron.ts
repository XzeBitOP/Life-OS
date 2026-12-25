import { query } from "./db";
import { ensureDay, weeklyReview } from "./domain";
import { notifyDailyQuest } from "./daily-quest";
import { catchUpDates, dueReportSundays } from "./cron-window";
import { canSendNow, dispatchDue, scheduleDay } from "./notify";
import { sendPush } from "./push";
import { getProfile, getSettings } from "./settings";
import { localDate, weekStart } from "./time";

async function claimEvent(kind: string, date: string, title: string, body: string) {
  const inserted = await query<{ id: string }>(
    `insert into system_events (kind, local_date, title, body, sent_at)
     values ($1,$2,$3,$4, now())
     on conflict (kind, local_date) do nothing
     returning id`,
    [kind, date, title, body],
  );
  return inserted.length > 0;
}

async function deliverWeeklyReports() {
  const profile = await getProfile();
  const settings = await getSettings();
  if (settings.notificationPaused) return { reports: 0, deferred: false };
  const today = localDate(profile.timezone);
  const sundays = dueReportSundays(today, profile.timezone);
  let reports = 0;
  let deferred = false;

  for (const sunday of sundays) {
    const already = await query<{ id: string }>(
      "select id from system_events where kind = 'weekly_report' and local_date = $1",
      [sunday],
    );
    if (already.length > 0) continue;
    if (!(await canSendNow())) {
      deferred = true;
      continue;
    }
    const start = weekStart(sunday, profile.timezone);
    const report = await weeklyReview(false, start);
    const claimed = await claimEvent(
      "weekly_report",
      sunday,
      "WEEKLY REPORT",
      "The Sunday system report is ready.",
    );
    if (!claimed) continue;
    await query(
      `insert into notifications (local_date, level, title, body, scheduled_for, sent_at)
       values ($1, 3, 'WEEKLY REPORT', 'The Sunday system report is ready.', now(), now())`,
      [sunday],
    );
    await sendPush({
      title: "WEEKLY REPORT",
      body: "The Sunday system report is ready.",
      url: "/review",
      tag: `lifeos-weekly-${sunday}`,
    });
    const { pendingProgression } = await import("./progression");
    const pending = await pendingProgression();
    if (pending.length > 0) {
      const levelClaimed = await claimEvent(
        "weekly_levelup",
        sunday,
        "LEVEL UP",
        "A quest target can rise. Accept or leave it.",
      );
      if (levelClaimed) {
        await query(
          `insert into notifications (local_date, level, title, body, scheduled_for, sent_at)
           values ($1, 3, 'LEVEL UP', 'A quest target can rise. Accept or leave it.', now(), now())`,
          [sunday],
        );
        await sendPush({
          title: "LEVEL UP",
          body: "A quest target can rise. Accept or leave it.",
          url: "/review",
          tag: `lifeos-levelup-${sunday}`,
        });
      }
    }
    reports += 1;
    void report;
  }

  return { reports, deferred };
}

export async function runCron() {
  await query("select pg_advisory_lock(7272742)");
  try {
    await query("update cron_state set last_started_at = now() where id = 1");
    const profile = await getProfile();
    const today = localDate(profile.timezone);
    const state = await query<{ last_success_at: string | Date | null }>(
      "select last_success_at from cron_state where id = 1",
    );
    const last = state[0]?.last_success_at ? new Date(state[0].last_success_at) : null;
    const lastLocal = last && !Number.isNaN(last.getTime()) ? localDate(profile.timezone, last) : null;
    const dates = catchUpDates(today, lastLocal);

    for (const date of dates) {
      await ensureDay(date);
      await scheduleDay(date);
      await notifyDailyQuest(date);
    }

    const { settleSmokingDays } = await import("./cigarettes");
    await settleSmokingDays();
    const dispatch = await dispatchDue();
    const weekly = await deliverWeeklyReports();
    await query("update cron_state set last_success_at = now() where id = 1");
    return { ...dispatch, dates, weekly };
  } finally {
    await query("select pg_advisory_unlock(7272742)");
  }
}
