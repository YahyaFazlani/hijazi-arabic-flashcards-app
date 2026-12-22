import { describe, expect, it } from 'vitest';
import { flashcardArabicSize } from '../src/ui/format';

describe('flashcardArabicSize', () => {
  it('keeps single words large', () => {
    expect(flashcardArabicSize('انحرجت')).toBe(52);
  });

  it('shrinks short sentences enough for one line', () => {
    expect(flashcardArabicSize('شبكت الشاحن.')).toBe(36);
    expect(flashcardArabicSize('مالي خلق أطلع اليوم')).toBe(28);
  });

  it('ignores vowel marks', () => {
    expect(flashcardArabicSize('مُسْتَشْفَى')).toBe(flashcardArabicSize('مستشفى'));
  });
});
