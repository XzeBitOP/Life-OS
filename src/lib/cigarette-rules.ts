export function cigaretteDayState(count: number, target: number) {
  const safeCount = Math.max(0, Math.floor(count));
  const safeTarget = Math.max(0, Math.floor(target));
  const within = safeCount <= safeTarget;
  const over = safeCount > safeTarget;
  const warning = safeTarget <= 0 ? safeCount > 0 : safeCount >= safeTarget;
  return { count: safeCount, target: safeTarget, within, over, warning };
}

export function startingTaperTarget(recentAverage: number, fallback: number) {
  if (Number.isFinite(recentAverage) && recentAverage > 0) return Math.max(0, Math.round(recentAverage));
  return Math.max(0, Math.round(fallback));
}

export function nextTaperTarget(current: number) {
  const safe = Math.max(0, Math.floor(current));
  if (safe <= 0) return 0;
  return Math.max(0, safe - (safe >= 10 ? 2 : 1));
}

export function averageCount(counts: number[]) {
  if (counts.length === 0) return 0;
  const total = counts.reduce((sum, count) => sum + count, 0);
  return Math.round((total / counts.length) * 10) / 10;
}

export function weekDelta(currentTotal: number, previousTotal: number) {
  return currentTotal - previousTotal;
}

export function daysWithinTarget(days: Array<{ count: number; target: number }>) {
  return days.filter((day) => day.count <= day.target).length;
}
