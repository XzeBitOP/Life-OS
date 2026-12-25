import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catchUpDates, dueReportSundays, quietPlacement } from "../src/lib/cron-window";

describe("hobby cron schedule", () => {
  it("uses 24 once-daily UTC jobs on /api/cron", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    expect(config.crons).toHaveLength(24);
    expect(config.crons.map((job) => job.schedule)).toEqual(
      Array.from({ length: 24 }, (_, hour) => `0 ${hour} * * *`),
    );
    expect(config.crons.every((job) => job.path === "/api/cron")).toBe(true);
  });
});

describe("cron catch-up window", () => {
  it("covers every local date since the last successful run", () => {
    expect(catchUpDates("2026-12-25", "2026-12-23")).toEqual(["2026-12-23", "2026-12-24", "2026-12-25"]);
    expect(catchUpDates("2026-12-25", null)).toEqual(["2026-12-24", "2026-12-25"]);
    expect(catchUpDates("2026-12-25", "2026-12-25")).toEqual(["2026-12-25"]);
  });

  it("caps a long outage at the lookback window", () => {
    expect(catchUpDates("2026-12-25", "2026-12-01")).toEqual([
      "2026-12-19",
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
    ]);
  });

  it("treats Sunday IST as due, and keeps the previous Sunday due until it is sent", () => {
    expect(dueReportSundays("2026-12-27", "Asia/Kolkata")).toEqual(["2026-12-27"]);
    expect(dueReportSundays("2026-12-28", "Asia/Kolkata")).toEqual(["2026-12-27"]);
  });

  it("moves an overnight quiet-hour reminder to the next morning", () => {
    expect(quietPlacement(23 * 60 + 45, "23:30", "06:00")).toEqual({ minutes: 6 * 60, dayOffset: 1 });
    expect(quietPlacement(5 * 60 + 30, "23:30", "06:00")).toEqual({ minutes: 6 * 60, dayOffset: 0 });
    expect(quietPlacement(7 * 60 + 30, "23:30", "06:00")).toEqual({ minutes: 7 * 60 + 30, dayOffset: 0 });
  });
});
