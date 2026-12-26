export const STALE_MS = 60 * 60 * 1000;

export type NoticeLevel = "all" | "important" | "off";

export function reminderDisposition(scheduledFor: Date, now: Date) {
  const age = now.getTime() - scheduledFor.getTime();
  if (age < 0) return "future" as const;
  if (age > STALE_MS) return "stale" as const;
  return "due" as const;
}

export function isImportantNotice(title: string, level: number) {
  return level >= 3 || /quest|penalty|weekly|level up|sos|critical/i.test(title);
}

export function shouldPushNotice(level: NoticeLevel, title: string, noticeLevel: number) {
  if (level === "off") return false;
  if (level === "important") return isImportantNotice(title, noticeLevel);
  return true;
}

export function combineNotices(items: Array<{ title: string; body: string }>) {
  if (items.length === 0) return null;
  if (items.length === 1) {
    return { title: items[0].title || "NOTIFICATION", body: items[0].body };
  }
  const preview = items
    .slice(0, 3)
    .map((item) => item.body)
    .join(" ");
  return {
    title: "SYSTEM",
    body: `${items.length} notices. ${preview}`.slice(0, 180),
  };
}

export function noticeDedupeKey(input: {
  commitmentId?: string | null;
  localDate: string;
  level: number;
  kind?: string;
}) {
  if (input.commitmentId) return `commitment:${input.commitmentId}:${input.localDate}:${input.level}`;
  if (input.kind) return `event:${input.kind}:${input.localDate}`;
  return `notice:${input.localDate}:${input.level}:${input.kind ?? "general"}`;
}
