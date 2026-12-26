import { beforeAll, describe, expect, it } from "vitest";

process.env.PGLITE_MEMORY = "1";
delete process.env.DATABASE_URL;
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;
delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

describe("notice dispatch persistence", () => {
  beforeAll(async () => {
    const { ensureDb } = await import("../src/lib/db");
    const { saveSettings, DEFAULT_SETTINGS } = await import("../src/lib/settings");
    await ensureDb();
    const freeDay = {
      weekday: 0,
      name: "Day",
      summary: "Free all day for the notice test.",
      blocks: [{ start: "00:00", end: "24:00", kind: "free" as const, label: "Free" }],
      gymStart: null,
      gymEnd: null,
      gymOptional: false,
      gymShort: false,
      tubeStart: null,
      tubeMinutes: 0,
      tubeLocation: null,
      questOpen: "06:15",
      questDeadline: "23:00",
      sleepStart: null,
      sleepEnd: null,
    };
    await saveSettings({
      ...DEFAULT_SETTINGS,
      quietHoursStart: "00:00",
      quietHoursEnd: "00:00",
      notificationPaused: false,
      notificationLevel: "all",
      weeklySchedule: Array.from({ length: 7 }, (_, weekday) => ({ ...freeDay, weekday })),
    });
  });

  it("drops stale reminders, sends a fresh one once, and ignores a duplicate dedupe key", async () => {
    const { query } = await import("../src/lib/db");
    const { dispatchDue, noticeInbox, acknowledgeAll } = await import("../src/lib/notify");
    const { saveSubscription } = await import("../src/lib/push");

    const today = new Date().toISOString().slice(0, 10);
    await query(
      `insert into notifications (local_date, level, title, body, scheduled_for, dedupe_key)
       values
         ($1, 1, 'NOTIFICATION', 'Fresh study reminder.', now() - interval '10 minutes', 'test:fresh'),
         ($1, 1, 'NOTIFICATION', 'Old gym reminder.', now() - interval '2 hours', 'test:stale'),
         ($1, 1, 'NOTIFICATION', 'Fresh study reminder.', now() - interval '10 minutes', 'test:fresh')
       on conflict do nothing`,
      [today],
    );

    const freshCount = await query<{ count: string }>(
      "select count(*)::text as count from notifications where dedupe_key = 'test:fresh'",
    );
    expect(Number(freshCount[0]?.count)).toBe(1);

    const first = await dispatchDue();
    expect(first.dropped).toBeGreaterThanOrEqual(1);
    expect(first.sent).toBeGreaterThanOrEqual(1);
    expect(first.pushed).toBe(1);

    const stale = await query<{ channel: string; sent_at: string | null; acknowledged_at: string | null }>(
      "select channel, sent_at, acknowledged_at from notifications where dedupe_key = 'test:stale'",
    );
    expect(stale[0]?.channel).toBe("dropped");
    expect(stale[0]?.sent_at).toBeTruthy();
    expect(stale[0]?.acknowledged_at).toBeTruthy();

    const fresh = await query<{ sent_at: string | null }>(
      "select sent_at from notifications where dedupe_key = 'test:fresh'",
    );
    expect(fresh[0]?.sent_at).toBeTruthy();

    const second = await dispatchDue();
    expect(second.sent).toBe(0);
    expect(second.pushed).toBe(0);

    const inbox = await noticeInbox();
    expect(inbox.items.some((item) => item.body === "Fresh study reminder.")).toBe(true);
    expect(inbox.items.some((item) => item.body === "Old gym reminder.")).toBe(false);

    await acknowledgeAll();
    const cleared = await noticeInbox();
    expect(cleared.count).toBe(0);

    await saveSubscription({
      endpoint: "https://example.test/push/kenil",
      p256dh: "p256dh",
      auth: "auth",
      userAgent: "test",
    });
    await saveSubscription({
      endpoint: "https://example.test/push/kenil",
      p256dh: "p256dh-2",
      auth: "auth-2",
      userAgent: "test",
    });
    const subs = await query<{ count: string; p256dh: string }>(
      "select count(*)::text as count, max(p256dh) as p256dh from push_subscriptions where endpoint = 'https://example.test/push/kenil'",
    );
    expect(Number(subs[0]?.count)).toBe(1);
    expect(subs[0]?.p256dh).toBe("p256dh-2");
  });

  it("evaluates titles when the database returns date objects", async () => {
    const { query } = await import("../src/lib/db");
    const { evaluateTitles } = await import("../src/lib/titles");
    await query(
      `insert into smoking_logs (local_date, cigarettes)
       values ($1, 0)
       on conflict (local_date) do update set cigarettes = 0`,
      [new Date().toISOString().slice(0, 10)],
    );
    await expect(evaluateTitles()).resolves.toEqual(expect.any(Array));
  });
});
