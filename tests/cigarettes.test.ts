import { describe, expect, it } from "vitest";
import {
  averageCount,
  cigaretteDayState,
  daysWithinTarget,
  nextTaperTarget,
  startingTaperTarget,
  weekDelta,
} from "../src/lib/cigarette-rules";
import { localDate } from "../src/lib/time";

describe("cigarette taper", () => {
  it("warns at the target and marks the day over only after the target is passed", () => {
    expect(cigaretteDayState(9, 10)).toMatchObject({ within: true, warning: false, over: false });
    expect(cigaretteDayState(10, 10)).toMatchObject({ within: true, warning: true, over: false });
    expect(cigaretteDayState(11, 10)).toMatchObject({ within: false, warning: true, over: true });
    expect(cigaretteDayState(0, 0)).toMatchObject({ within: true, warning: false, over: false });
    expect(cigaretteDayState(1, 0)).toMatchObject({ within: false, warning: true, over: true });
  });

  it("starts the taper from the recent average and lowers it gradually", () => {
    expect(startingTaperTarget(12.4, 20)).toBe(12);
    expect(startingTaperTarget(0, 20)).toBe(20);
    expect(nextTaperTarget(12)).toBe(10);
    expect(nextTaperTarget(4)).toBe(3);
    expect(nextTaperTarget(0)).toBe(0);
  });

  it("summarizes the 7-day average, week change, and days under target", () => {
    expect(averageCount([10, 8, 9, 7, 6, 6, 5])).toBe(7.3);
    expect(weekDelta(40, 52)).toBe(-12);
    expect(daysWithinTarget([
      { count: 8, target: 10 },
      { count: 10, target: 10 },
      { count: 11, target: 10 },
    ])).toBe(2);
  });

  it("keeps the cigarette day on the IST boundary", () => {
    expect(localDate("Asia/Kolkata", new Date("2026-12-25T18:29:00.000Z"))).toBe("2026-12-25");
    expect(localDate("Asia/Kolkata", new Date("2026-12-25T18:30:00.000Z"))).toBe("2026-12-26");
  });
});
