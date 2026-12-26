import { query } from "./db";
import { sendPush } from "./push";
import { inQuietHours, levelsForIntensity, shouldFirmRemind } from "./rules";
import { getProfile, getSettings } from "./settings";
import { addDays, localDate, zonedDate, zonedParts } from "./time";
import { hhmmFromMinutes, quietPlacement } from "./cron-window";

function sqlDay(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return text.slice(0, 10);
}

const LEVEL_COPY: Record<number, (name: string) => { title: string; body: string }> = {
  1: (name) => ({ title: "NOTIFICATION", body: `${name} is waiting.` }),
  2: (name) => ({ title: "NOTIFICATION", body: `You have not checked in for ${name}. Are you postponing it?` }),
  3: (name) => ({ title: "QUEST", body: `${name} has been postponed. Can you complete it now?` }),
  4: (name) => ({ title: "NOTIFICATION", body: `${name} remains incomplete. Log what happened honestly.` }),
};

function anchorMinutes(level: number, shiftEndHour: number | null) {
  if (shiftEndHour !== null && shiftEndHour >= 0 && shiftEndHour < 10) {
    const base = Math.min(22, shiftEndHour + 2);
    return { 1: base * 60, 2: (base + 2) * 60, 3: (base + 5) * 60, 4: 21 * 60 + 30 }[level] ?? 12 * 60;
  }
  return { 1: 7 * 60 + 30, 2: 9 * 60 + 30, 3: 12 * 60, 4: 21 * 60 + 30 }[level] ?? 12 * 60;
}

export async function scheduleDay(date: string) {
  const profile = await getProfile();
  const settings = await getSettings();
  const shifts = await query<{ end_at: string | null; extended_duty: boolean; critical_interruption: boolean }>(
    "select end_at, extended_duty, critical_interruption from shifts where local_date = $1 order by created_at desc limit 1",
    [date],
  );
  const shift = shifts[0];
  const shiftEndHour = shift?.end_at ? zonedParts(new Date(shift.end_at), profile.timezone).hour : null;
  const emergency = settings.emergencyMode || Boolean(shift?.critical_interruption);
  const extended = Boolean(shift?.extended_duty);

  const logs = await query<{
    id: string;
    commitment_id: string;
    status: string;
    name: string;
    category: string;
  }>(
    `select l.id, l.commitment_id, l.status, c.name, c.category
     from commitment_logs l join commitments c on c.id = l.commitment_id
     where l.local_date = $1 and c.active = true`,
    [date],
  );

  const { resolvedDay, nextNotifyTime } = await import("./schedule");
  const levels = levelsForIntensity(settings.notificationIntensity);
  for (const log of logs) {
    if (!["pending", "in_progress", "rescheduled"].includes(log.status)) continue;
    for (const level of levels) {
      if (level > 1 && !shouldFirmRemind(log.category, emergency, extended)) continue;
      const placedQuiet = quietPlacement(
        anchorMinutes(level, shiftEndHour),
        settings.quietHoursStart,
        settings.quietHoursEnd,
      );
      const placeDate = addDays(date, placedQuiet.dayOffset);
      const dayPlan = await resolvedDay(placeDate, profile.timezone);
      const raw = hhmmFromMinutes(placedQuiet.minutes);
      let placed = nextNotifyTime(dayPlan, raw);
      let whenDate = placeDate;
      if (!placed) {
        whenDate = addDays(placeDate, 1);
        const nextPlan = await resolvedDay(whenDate, profile.timezone);
        placed = nextNotifyTime(nextPlan, nextPlan.questOpen) ?? nextPlan.questOpen;
      }
      const when = zonedDate(whenDate, placed, profile.timezone);
      const copy = LEVEL_COPY[level](log.name);
      await query(
        `insert into notifications (commitment_id, local_date, level, title, body, scheduled_for, dedupe_key)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict do nothing`,
        [
          log.commitment_id,
          date,
          level,
          copy.title,
          copy.body,
          when.toISOString(),
          `commitment:${log.commitment_id}:${date}:${level}`,
        ],
      );
    }
  }
}

export async function scheduleToday() {
  const profile = await getProfile();
  await scheduleDay(localDate(profile.timezone));
}

export async function canSendNow(critical = false) {
  if (critical) return true;
  const profile = await getProfile();
  const settings = await getSettings();
  const now = new Date();
  const parts = zonedParts(now, profile.timezone);
  const minutes = parts.hour * 60 + parts.minute;
  if (inQuietHours(minutes, settings.quietHoursStart, settings.quietHoursEnd)) return false;
  const { resolvedDay, canNotifyAt } = await import("./schedule");
  const dayPlan = await resolvedDay(localDate(profile.timezone), profile.timezone);
  const hhmm = hhmmFromMinutes(minutes);
  return canNotifyAt(dayPlan, hhmm);
}

function noticeLevel(settings: { notificationPaused: boolean; notificationLevel?: string }): "all" | "important" | "off" {
  if (settings.notificationPaused || settings.notificationLevel === "off") return "off";
  if (settings.notificationLevel === "important") return "important";
  return "all";
}

export async function dispatchDue() {
  const settings = await getSettings();
  const level = noticeLevel(settings);
  const now = new Date();
  const { reminderDisposition, shouldPushNotice, combineNotices } = await import("./notice-rules");

  const due = await query<{
    id: string;
    title: string;
    body: string;
    level: number;
    commitment_id: string | null;
    local_date: string;
    scheduled_for: string;
  }>(
    `select id, title, body, level, commitment_id, local_date, scheduled_for
     from notifications
     where sent_at is null
       and scheduled_for <= now()
       and (snoozed_until is null or snoozed_until <= now())
     order by scheduled_for asc`,
  );

  const { isCriticalTitle } = await import("./schedule");
  let sent = 0;
  let deferred = 0;
  let dropped = 0;
  const batch: Array<{ id: string; title: string; body: string }> = [];

  for (const item of due) {
    if (item.commitment_id) {
      const logs = await query<{ status: string }>(
        "select status from commitment_logs where commitment_id = $1 and local_date = $2",
        [item.commitment_id, sqlDay(item.local_date)],
      );
      if (logs[0] && !["pending", "in_progress", "rescheduled"].includes(logs[0].status)) {
        await query(
          "update notifications set sent_at = now(), acknowledged_at = now() where id = $1 and sent_at is null",
          [item.id],
        );
        continue;
      }
    }

    const disposition = reminderDisposition(new Date(item.scheduled_for), now);
    if (disposition === "stale") {
      await query(
        "update notifications set sent_at = now(), acknowledged_at = now(), channel = 'dropped' where id = $1 and sent_at is null",
        [item.id],
      );
      await query("insert into notification_logs (notification_id, event, detail) values ($1,'dropped',$2)", [
        item.id,
        "Older than one hour",
      ]);
      dropped += 1;
      continue;
    }

    const critical = isCriticalTitle(item.title);
    if (!(await canSendNow(critical))) {
      await query("insert into notification_logs (notification_id, event, detail) values ($1,'deferred',$2)", [
        item.id,
        "quiet hours",
      ]);
      deferred += 1;
      continue;
    }

    const claimed = await query<{ id: string }>(
      "update notifications set sent_at = now() where id = $1 and sent_at is null returning id",
      [item.id],
    );
    if (claimed.length === 0) continue;
    if (shouldPushNotice(level, item.title, item.level)) {
      batch.push({ id: item.id, title: item.title, body: item.body });
    } else {
      await query("update notifications set acknowledged_at = now(), channel = 'in_app' where id = $1", [item.id]);
    }
    sent += 1;
  }

  const combined = combineNotices(batch);
  if (combined) {
    const push = await sendPush({
      title: combined.title,
      body: combined.body,
      url: "/",
      tag: "lifeos-hourly",
    });
    for (const item of batch) {
      await query("update notifications set channel = $2 where id = $1", [
        item.id,
        push.sent > 0 ? "push" : "in_app",
      ]);
      await query("insert into notification_logs (notification_id, event, detail) values ($1,$2,$3)", [
        item.id,
        "sent",
        JSON.stringify({ combined: batch.length, push }),
      ]);
    }
  }

  return { sent, deferred, dropped, pushed: combined ? 1 : 0, skipped: level === "off" ? "off" : null };
}

export async function noticeInbox() {
  await query(
    `update notifications
     set acknowledged_at = now()
     where acknowledged_at is null
       and sent_at is not null
       and sent_at < now() - interval '1 hour'`,
  );
  const items = await query<{ id: string; title: string; body: string; level: number; local_date: string }>(
    `select id, title, body, level, local_date
     from notifications
     where sent_at is not null and acknowledged_at is null
     order by sent_at desc
     limit 20`,
  );
  return { count: items.length, items };
}

export async function pendingPopups() {
  const inbox = await noticeInbox();
  return inbox.items.slice(0, 1);
}

export async function acknowledgeAll() {
  await query(
    "update notifications set acknowledged_at = now() where sent_at is not null and acknowledged_at is null",
  );
}

export async function acknowledge(id: string, action: "yes" | "no" | "snooze") {
  const settings = await getSettings();
  const rows = await query<{ commitment_id: string | null; local_date: string }>(
    "select commitment_id, local_date from notifications where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) throw Object.assign(new Error("Notification not found."), { status: 404 });

  if (action === "snooze") {
    if (!row.commitment_id) {
      await query("update notifications set acknowledged_at = now() where id = $1", [id]);
      return;
    }
    const logs = await query<{ id: string; postpone_count: number }>(
      "select id, postpone_count from commitment_logs where commitment_id = $1 and local_date = $2",
      [row.commitment_id, sqlDay(row.local_date)],
    );
    const count = logs[0]?.postpone_count ?? 0;
    if (count >= settings.snoozeLimit) {
      throw Object.assign(new Error("Snooze limit reached for this commitment."), { status: 400 });
    }
    await query("update commitment_logs set postpone_count = postpone_count + 1, status = 'rescheduled', updated_at = now() where id = $1", [
      logs[0].id,
    ]);
    await query(
      "update notifications set acknowledged_at = now(), snoozed_until = now() + interval '30 minutes' where id = $1",
      [id],
    );
    return;
  }

  await query("update notifications set acknowledged_at = now() where id = $1", [id]);
}

export async function queueTestNotification() {
  const profile = await getProfile();
  const date = localDate(profile.timezone);
  const rows = await query<{ id: string }>(
    `insert into notifications (local_date, level, title, body, scheduled_for, sent_at)
     values ($1, 1, 'NOTIFICATION', 'Test signal from LIFE OS. If this reached your phone, push is working.', now(), now())
     returning id`,
    [date],
  );
  const push = await sendPush({
    title: "NOTIFICATION",
    body: "Test signal from LIFE OS. If this reached your phone, push is working.",
    url: "/",
    tag: "lifeos-test",
  });
  await query("insert into notification_logs (notification_id, event, detail) values ($1,'test',$2)", [
    rows[0].id,
    JSON.stringify(push),
  ]);
  return { id: rows[0].id, push };
}
