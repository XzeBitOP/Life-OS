import { addDays, weekdayIndex } from "./time";
import { hhmmToMinutes, inQuietHours } from "./rules";

export const CRON_LOOKBACK_DAYS = 7;

export function catchUpDates(today: string, lastSuccessLocal: string | null, maxDays = CRON_LOOKBACK_DAYS) {
  const earliest = addDays(today, -(maxDays - 1));
  let start = lastSuccessLocal ?? addDays(today, -1);
  if (start > today) start = today;
  if (start < earliest) start = earliest;
  const dates: string[] = [];
  for (let cursor = start; cursor <= today; cursor = addDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
}

export function dueReportSundays(today: string, timeZone: string, lookbackDays = CRON_LOOKBACK_DAYS) {
  const sundays: string[] = [];
  for (let offset = 0; offset < lookbackDays; offset += 1) {
    const date = addDays(today, -offset);
    if (weekdayIndex(date, timeZone) === 0) sundays.push(date);
  }
  return sundays;
}

export function quietPlacement(anchorMinutes: number, quietStart: string, quietEnd: string) {
  if (!inQuietHours(anchorMinutes, quietStart, quietEnd)) {
    return { minutes: anchorMinutes, dayOffset: 0 };
  }
  const start = hhmmToMinutes(quietStart);
  const end = hhmmToMinutes(quietEnd);
  const overnight = start > end;
  if (overnight && anchorMinutes >= start) {
    return { minutes: end, dayOffset: 1 };
  }
  return { minutes: end, dayOffset: 0 };
}

export function hhmmFromMinutes(minutes: number) {
  const wrapped = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}
