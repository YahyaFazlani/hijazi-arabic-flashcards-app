import { describe, expect, it } from 'vitest';
import { flashcardArabicSize, flashcardPictureHeight } from '../src/ui/format';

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

describe('flashcardPictureHeight', () => {
  it('gives the picture 40% of a full-size card', () => {
    expect(flashcardPictureHeight(500)).toBe(200);
    expect(flashcardPictureHeight(300)).toBe(120);
  });

  it('leaves the picture out of a small card, so the prompt stays readable', () => {
    expect(flashcardPictureHeight(299)).toBe(0);
  });
});
