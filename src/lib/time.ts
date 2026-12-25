export const DEFAULT_TZ = "Asia/Kolkata";

export function zonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday ?? "",
  };
}

export function localDate(timeZone: string, date = new Date()) {
  return zonedParts(date, timeZone).date;
}

export function monthKey(local: string) {
  return local.slice(0, 7);
}

export function weekdayIndex(local: string, timeZone: string) {
  const noon = zonedDate(local, "12:00", timeZone);
  const wd = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(noon);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
}

export function zonedDate(local: string, hhmm: string, timeZone: string) {
  const guess = new Date(`${local}T${hhmm}:00.000Z`);
  const parts = zonedParts(guess, timeZone);
  const asUtc = Date.UTC(
    Number(local.slice(0, 4)),
    Number(local.slice(5, 7)) - 1,
    Number(local.slice(8, 10)),
    Number(hhmm.slice(0, 2)),
    Number(hhmm.slice(3, 5)),
  );
  const shown = Date.UTC(
    Number(parts.date.slice(0, 4)),
    Number(parts.date.slice(5, 7)) - 1,
    Number(parts.date.slice(8, 10)),
    parts.hour,
    parts.minute,
  );
  return new Date(guess.getTime() + (asUtc - shown));
}

export function addDays(local: string, days: number) {
  const date = new Date(`${local}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekStart(local: string, timeZone: string) {
  const idx = weekdayIndex(local, timeZone);
  const mondayOffset = idx === 0 ? -6 : 1 - idx;
  return addDays(local, mondayOffset);
}

export function formatIst(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function rupees(paise: number) {
  return paise / 100;
}

export function formatInr(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}
