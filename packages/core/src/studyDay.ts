/** Local hour a new study day begins, so practice just after midnight still belongs to the evening before. */
const DAY_STARTS_AT = 4;

export interface StudyDay {
  /** First moment of the day (inclusive), as an ISO time. */
  start: string;
  /** First moment of the next day (exclusive), as an ISO time. */
  end: string;
}

/** The study day a moment falls in, in the device's timezone. */
export function studyDay(at: Date): StudyDay {
  const start = new Date(at);
  if (start.getHours() < DAY_STARTS_AT) start.setDate(start.getDate() - 1);
  start.setHours(DAY_STARTS_AT, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

/** Whole study days from now until a moment: 0 is today, 1 tomorrow, negative is past. */
export function daysUntil(at: Date, now: Date): number {
  const startOf = (d: Date): number => new Date(studyDay(d).start).getTime();
  // Rounding absorbs the 23- and 25-hour days when clocks change.
  return Math.round((startOf(at) - startOf(now)) / 86_400_000);
}
