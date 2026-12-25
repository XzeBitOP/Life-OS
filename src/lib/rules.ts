export function awardAmount(rulePaise: number, earnedPaise: number, capPaise: number) {
  const room = Math.max(0, capPaise - earnedPaise);
  return Math.min(Math.max(0, rulePaise), room);
}

export function canSpend(availablePaise: number, amountPaise: number, essential: boolean) {
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return { ok: false as const, message: "Enter a positive amount." };
  }
  if (!essential && amountPaise > availablePaise) {
    return {
      ok: false as const,
      message: "This purchase exceeds the money you have earned permission to spend.",
    };
  }
  return { ok: true as const, message: "" };
}

export function hhmmToMinutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return (hour || 0) * 60 + (minute || 0);
}

export function inQuietHours(nowMinutes: number, start: string, end: string) {
  const from = hhmmToMinutes(start);
  const to = hhmmToMinutes(end);
  if (from === to) return false;
  if (from < to) return nowMinutes >= from && nowMinutes < to;
  return nowMinutes >= from || nowMinutes < to;
}

export function levelsForIntensity(intensity: "low" | "normal" | "high") {
  if (intensity === "low") return [1, 4];
  if (intensity === "high") return [1, 2, 3, 4];
  return [1, 2, 4];
}

export function shouldFirmRemind(category: string, emergency: boolean, extended: boolean) {
  void extended;
  if (!emergency) return true;
  return category === "sadhana" || category === "smoking" || category === "energy";
}

export function smokeFreeStreak(days: Array<{ date: string; cigarettes: number }>, today: string) {
  const map = new Map(days.map((day) => [day.date, day.cigarettes]));
  let current = 0;
  let cursor = today;
  if (!map.has(today)) {
    cursor = shiftDate(today, -1);
  }
  while (map.has(cursor) && (map.get(cursor) ?? 1) === 0) {
    current += 1;
    cursor = shiftDate(cursor, -1);
  }

  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let best = 0;
  let run = 0;
  let prev = "";
  for (const day of sorted) {
    if (day.cigarettes === 0 && (prev === "" || shiftDate(prev, 1) === day.date)) run += 1;
    else run = day.cigarettes === 0 ? 1 : 0;
    best = Math.max(best, run);
    prev = day.date;
  }
  return { current, best };
}

function shiftDate(local: string, days: number) {
  const date = new Date(`${local}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function improvementTarget(current: number, previous: number, alreadyAtGoal: boolean) {
  if (alreadyAtGoal) return { target: current, note: "Already at a sensible ceiling or zero-consumption goal." };
  if (previous <= 0) return { target: current, note: "No previous baseline yet." };
  return { target: Math.round(previous * 1.1 * 10) / 10, note: "About 10% above last month, where that is realistic." };
}

export function statScore(ratio: number) {
  return Math.max(1, Math.min(99, Math.round(ratio * 99)));
}

export function shouldEnterPenalty(input: {
  pastDeadline: boolean;
  complete: boolean;
  restDay: boolean;
  protectedShift: boolean;
}) {
  return input.pastDeadline && !input.complete && !input.restDay && !input.protectedShift;
}

export function canUseRestDay(usedThisMonth: number, limit: number) {
  return usedThisMonth < limit;
}

export function resistedRate(resisted: number, total: number) {
  if (total <= 0) return 0;
  return Math.round((resisted / total) * 100);
}

export function nextLift(weightKg: number, reps: number, sets: number, mode: "raise" | "hold" | "deload") {
  if (mode === "hold") return { weightKg, reps, sets, change: "hold" as const };
  if (mode === "deload") {
    const next = Math.max(0, Math.round((weightKg * 0.9) * 2) / 2);
    return { weightKg: next, reps, sets, change: "deload" as const };
  }
  if (weightKg > 0 && weightKg < 20) return { weightKg: weightKg + 1, reps, sets, change: "weight" as const };
  if (weightKg >= 20) return { weightKg: weightKg + 2.5, reps, sets, change: "weight" as const };
  if (reps < 12) return { weightKg, reps: reps + 1, sets, change: "reps" as const };
  return { weightKg, reps, sets: sets + 1, change: "sets" as const };
}

export function hourBucket(hour: number) {
  if (hour < 6) return "night";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  if (hour < 21) return "evening";
  return "late";
}
