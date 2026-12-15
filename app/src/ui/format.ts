import { daysUntil } from '@kilma/core';
import type { TodayCounts } from '../data/localStore';

/** "New", "Now", "Today", "Tomorrow", "In 5 days", "In 3 months": when a card next needs practice. */
export function describeDue(due: string | null, now: Date): string {
  if (due === null) return 'New';
  const at = new Date(due);
  if (at <= now) return 'Now';
  const days = daysUntil(at, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 60) return `In ${days} days`;
  return `In ${Math.round(days / 30)} months`;
}

/** "12 to review · 10 new", leaving out whichever is zero; empty when nothing is left today. */
export const describeToday = ({ review, fresh }: TodayCounts): string =>
  [review > 0 ? `${review} to review` : '', fresh > 0 ? `${fresh} new` : ''].filter(Boolean).join(' · ');

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
