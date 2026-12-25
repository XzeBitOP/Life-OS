import { describe, expect, it } from "vitest";
import { awardAmount, canSpend, canUseRestDay, improvementTarget, inQuietHours, levelsForIntensity, nextLift, resistedRate, shouldEnterPenalty, shouldFirmRemind, smokeFreeStreak } from "../src/lib/rules";
import { levelFromXp } from "../src/lib/xp";
import { DEFAULT_WEEKLY_SCHEDULE, canNotifyAt, nextNotifyTime } from "../src/lib/schedule";

describe("reward economy", () => {
  it("never awards past the monthly cap", () => {
    expect(awardAmount(10000, 1_995_000, 2_000_000)).toBe(5000);
    expect(awardAmount(10000, 2_000_000, 2_000_000)).toBe(0);
  });

  it("blocks non-essential spending above the earned balance", () => {
    expect(canSpend(5000, 8000, false).ok).toBe(false);
    expect(canSpend(5000, 8000, true).ok).toBe(true);
    expect(canSpend(5000, 0, false).ok).toBe(false);
  });
});

describe("notifications", () => {
  it("treats overnight quiet hours as quiet", () => {
    expect(inQuietHours(23 * 60 + 45, "23:30", "06:30")).toBe(true);
    expect(inQuietHours(6 * 60, "23:30", "06:30")).toBe(true);
    expect(inQuietHours(8 * 60, "23:30", "06:30")).toBe(false);
  });

  it("does not send firm reminders for gym during emergency duty", () => {
    expect(shouldFirmRemind("fitness", true, false)).toBe(false);
    expect(shouldFirmRemind("smoking", true, false)).toBe(true);
    expect(levelsForIntensity("normal")).toEqual([1, 2, 4]);
  });
});

describe("streaks and levels", () => {
  it("resets the current smoke-free streak after a cigarette without erasing the best streak", () => {
    const streak = smokeFreeStreak(
      [
        { date: "2026-12-20", cigarettes: 0 },
        { date: "2026-12-21", cigarettes: 0 },
        { date: "2026-12-22", cigarettes: 0 },
        { date: "2026-12-23", cigarettes: 2 },
        { date: "2026-12-24", cigarettes: 0 },
      ],
      "2026-12-24",
    );
    expect(streak.current).toBe(1);
    expect(streak.best).toBe(3);
  });

  it("levels up from accumulated XP", () => {
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(80).level).toBe(2);
  });

  it("does not force a 10 percent increase when the goal is already met", () => {
    expect(improvementTarget(0, 4, true).note).toContain("ceiling");
  });

  it("enters the penalty zone only after the deadline when the quest is unfinished", () => {
    expect(shouldEnterPenalty({ pastDeadline: true, complete: false, restDay: false, protectedShift: false })).toBe(true);
    expect(shouldEnterPenalty({ pastDeadline: true, complete: false, restDay: true, protectedShift: false })).toBe(false);
    expect(shouldEnterPenalty({ pastDeadline: true, complete: false, restDay: false, protectedShift: true })).toBe(false);
    expect(canUseRestDay(4, 4)).toBe(false);
    expect(resistedRate(3, 4)).toBe(75);
  });

  it("raises dumbbells by a small step and deloads when asked", () => {
    expect(nextLift(10, 10, 3, "raise")).toMatchObject({ weightKg: 11, change: "weight" });
    expect(nextLift(40, 8, 3, "raise")).toMatchObject({ weightKg: 42.5, change: "weight" });
    expect(nextLift(10, 10, 3, "deload").weightKg).toBe(9);
    expect(nextLift(10, 10, 3, "hold").weightKg).toBe(10);
  });
});

describe("weekly schedule", () => {
  const monday = DEFAULT_WEEKLY_SCHEDULE.find((day) => day.weekday === 1)!;
  const saturday = DEFAULT_WEEKLY_SCHEDULE.find((day) => day.weekday === 6)!;
  const sunday = DEFAULT_WEEKLY_SCHEDULE.find((day) => day.weekday === 0)!;

  it("allows Monday reminders during the night shift and holds them during night sleep", () => {
    expect(canNotifyAt(monday, "12:00")).toBe(true);
    expect(canNotifyAt(monday, "15:00")).toBe(true);
    expect(canNotifyAt(monday, "21:00")).toBe(true);
    expect(canNotifyAt(monday, "23:45")).toBe(false);
    expect(canNotifyAt(monday, "05:30")).toBe(false);
    expect(nextNotifyTime(monday, "05:30")).toBe("06:00");
  });

  it("keeps Saturday and Sunday hospital stretches usable and uses a bedtime deadline", () => {
    expect(canNotifyAt(saturday, "12:30")).toBe(true);
    expect(canNotifyAt(saturday, "16:00")).toBe(true);
    expect(canNotifyAt(sunday, "07:00")).toBe(true);
    expect(canNotifyAt(sunday, "15:00")).toBe(true);
    expect(saturday.questDeadline).toBe("23:00");
    expect(sunday.questDeadline).toBe("23:00");
    expect(saturday.gymStart).toBe("11:15");
    expect(saturday.gymOptional).toBe(true);
    expect(monday.gymStart).toBe("11:00");
  });
});
