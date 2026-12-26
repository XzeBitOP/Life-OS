import { describe, expect, it } from "vitest";
import {
  combineNotices,
  isImportantNotice,
  noticeDedupeKey,
  reminderDisposition,
  shouldPushNotice,
} from "../src/lib/notice-rules";

describe("reminder catch-up", () => {
  const now = new Date("2026-12-26T06:00:00.000Z");

  it("sends a reminder only inside the last hour and drops older ones", () => {
    expect(reminderDisposition(new Date("2026-12-26T05:30:00.000Z"), now)).toBe("due");
    expect(reminderDisposition(new Date("2026-12-26T04:59:00.000Z"), now)).toBe("stale");
    expect(reminderDisposition(new Date("2026-12-26T06:10:00.000Z"), now)).toBe("future");
  });

  it("merges several due reminders into one system message", () => {
    expect(combineNotices([{ title: "QUEST", body: "Study is waiting." }])).toEqual({
      title: "QUEST",
      body: "Study is waiting.",
    });
    expect(combineNotices([
      { title: "QUEST", body: "Study is waiting." },
      { title: "NOTIFICATION", body: "Gym is waiting." },
      { title: "NOTIFICATION", body: "Sadhana is waiting." },
    ])?.title).toBe("SYSTEM");
    expect(combineNotices([
      { title: "QUEST", body: "Study is waiting." },
      { title: "NOTIFICATION", body: "Gym is waiting." },
    ])?.body).toContain("2 notices");
  });

  it("keeps one dedupe key per reminder per day", () => {
    expect(noticeDedupeKey({ commitmentId: "abc", localDate: "2026-12-26", level: 1 })).toBe(
      "commitment:abc:2026-12-26:1",
    );
    expect(noticeDedupeKey({ localDate: "2026-12-26", level: 3, kind: "daily_morning" })).toBe(
      "event:daily_morning:2026-12-26",
    );
  });

  it("honors the notification level", () => {
    expect(shouldPushNotice("off", "QUEST", 3)).toBe(false);
    expect(shouldPushNotice("important", "NOTIFICATION", 1)).toBe(false);
    expect(shouldPushNotice("important", "PENALTY ZONE", 3)).toBe(true);
    expect(shouldPushNotice("all", "NOTIFICATION", 1)).toBe(true);
    expect(isImportantNotice("WEEKLY REPORT", 3)).toBe(true);
  });
});
