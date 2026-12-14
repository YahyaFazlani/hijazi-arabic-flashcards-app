const DAY_MS = 86_400_000;

/** "New", "Now", "Tomorrow", "In 5 days", "In 3 months": when a card next needs practice. */
export function describeDue(due: string | null, now: Date): string {
  if (due === null) return 'New';
  const ms = new Date(due).getTime() - now.getTime();
  if (ms <= 0) return 'Now';
  if (ms < DAY_MS) return 'Later today';
  const days = Math.round(ms / DAY_MS);
  if (days === 1) return 'Tomorrow';
  if (days < 60) return `In ${days} days`;
  return `In ${Math.round(days / 30)} months`;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
