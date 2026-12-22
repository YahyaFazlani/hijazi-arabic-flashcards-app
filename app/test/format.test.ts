import { describe, expect, it } from 'vitest';
import { flashcardArabicSize, flashcardPictureHeight, shrinkToFit } from '../src/ui/format';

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

describe('shrinkToFit', () => {
  it('leaves content that fits alone', () => {
    expect(shrinkToFit(1, 300, 300)).toBe(1);
    expect(shrinkToFit(0.8, 240, 240)).toBe(0.8);
  });

  it('settles on a scale that fits, for text that rewraps as it shrinks', () => {
    // Text at half the size is half as tall and needs half the lines.
    const heightAt = (scale: number): number => 500 * scale ** 2;
    let scale = 1;
    for (let i = 0; i < 10; i++) scale = shrinkToFit(scale, heightAt(scale), 340);
    expect(heightAt(scale)).toBeLessThanOrEqual(340);
    expect(scale).toBeGreaterThan(0.75);
  });

  it('stops before text gets too small to read', () => {
    let scale = 1;
    for (let i = 0; i < 50; i++) scale = shrinkToFit(scale, 5000, 100);
    expect(scale).toBe(0.6);
  });
});
