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

/**
 * Font size for the Arabic prompt on a flashcard: single words read large, short sentences fit on one line.
 * Steps come from Noto Kufi Arabic Bold's widths on a phone-wide card. Vowel marks take no width, so they don't count.
 */
export function flashcardArabicSize(arabic: string): number {
  const letters = arabic.trim().replace(/\p{M}/gu, '').length;
  if (letters <= 8) return 52;
  if (letters <= 10) return 44;
  if (letters <= 14) return 36;
  if (letters <= 20) return 28;
  return 26;
}

/** Room for the picture above a flashcard's prompt. None on a small card (keyboard open), where the prompt needs it all. */
export const flashcardPictureHeight = (cardHeight: number): number => (cardHeight < 300 ? 0 : cardHeight * 0.4);

const MIN_SCALE = 0.6;
/**
 * The next text scale to try when content is `height` tall at `scale` and has `available` room. Returns the same
 * scale once it fits. Smaller text also needs fewer lines, hence the square root.
 */
export function shrinkToFit(scale: number, height: number, available: number): number {
  if (height <= available) return scale;
  return Math.max(MIN_SCALE, scale * Math.min(0.97, Math.sqrt(available / height)));
}
