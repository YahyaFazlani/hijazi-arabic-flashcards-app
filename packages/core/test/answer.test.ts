import { describe, expect, it } from 'vitest';
import { acceptedAnswersFor, arabicKey, checkArabicAnswer, checkAnswer } from '../src/answer.ts';

describe('checkAnswer', () => {
  const embarrassed = ['I got embarrassed', 'embarrassed'];
  it('accepts the key word alone (design example)', () => {
    expect(checkAnswer('embarrassed', ['I got embarrassed'])).toBe(true);
  });
  it('accepts full phrase, case and punctuation insensitive', () => {
    expect(checkAnswer('I got Embarrassed!', embarrassed)).toBe(true);
  });
  it('accepts a one-letter typo in a long word', () => {
    expect(checkAnswer('embarassed', embarrassed)).toBe(true);
  });
  it('rejects a wrong meaning', () => {
    expect(checkAnswer('relieved', embarrassed)).toBe(false);
  });
  it('rejects empty or stop-word-only input', () => {
    expect(checkAnswer('', embarrassed)).toBe(false);
    expect(checkAnswer('I got', embarrassed)).toBe(false);
  });
  it('rejects an answer that drops a negation', () => {
    expect(checkAnswer('mood', ["I'm not in the mood"])).toBe(false);
    expect(checkAnswer('not in the mood', ["I'm not in the mood"])).toBe(true);
  });
  it('matches any of several accepted answers', () => {
    expect(checkAnswer('I think', ['I expect', 'I think'])).toBe(true);
  });
});

describe('arabicKey', () => {
  it('ignores diacritics, tatweel and extra spaces', () => {
    expect(arabicKey('مَالِي  خُلق')).toBe(arabicKey('مالي خلق'));
    expect(arabicKey('يـلا')).toBe('يلا');
  });
});

describe('acceptedAnswersFor', () => {
  it('puts english first and drops blanks and repeats', () => {
    expect(acceptedAnswersFor(' hungry ', ['starving', 'hungry', ' '])).toEqual(['hungry', 'starving']);
  });
});

describe('checkArabicAnswer', () => {
  it('accepts the Arabic without diacritics, or the transliteration without accents', () => {
    expect(checkArabicAnswer('جوعان', 'جُوعان', 'jūʿān')).toBe(true);
    expect(checkArabicAnswer('مالي  خلق', 'مالي خلق')).toBe(true);
    expect(checkArabicAnswer('juan', 'جوعان', 'jūʿān')).toBe(true);
    expect(checkArabicAnswer('شبعان', 'جوعان', 'jūʿān')).toBe(false);
    expect(checkArabicAnswer('hungry', 'جوعان', 'jūʿān')).toBe(false);
    expect(checkArabicAnswer('', 'جوعان', '')).toBe(false);
  });
  it('ignores punctuation on either side, such as a full stop saved with a sentence', () => {
    expect(checkArabicAnswer('مسحت الطاولة', 'مسحت الطاولة.')).toBe(true);
    expect(checkArabicAnswer('ايش تبغى؟', 'إيش تبغى')).toBe(true);
    expect(checkArabicAnswer('masaht at-tawla', 'مسحت الطاولة.', 'masaḥt aṭ-ṭāwla.')).toBe(true);
  });
  it('ignores differences you cannot see: direction marks, zero-width joiners, Quranic marks, Persian letter codes', () => {
    const card = 'كبّيت القهوة.';
    for (const hidden of ['‏', '‎', '؜', '‌', '‍', '⁨', '﻿', 'ۡ']) {
      expect(checkArabicAnswer(`كبيت${hidden} القهوة`, card)).toBe(true);
      expect(checkArabicAnswer('كبيت القهوة', `${hidden}${card}${hidden}`)).toBe(true);
    }
    expect(checkArabicAnswer('کبیت القهوة', card)).toBe(true);
    expect(checkArabicAnswer('شربت القهوة', card)).toBe(false);
    expect(checkArabicAnswer('‏', card)).toBe(false);
  });
  it('accepts letters people often type plainly: hamza seats, alif maqsura, ta marbuta', () => {
    expect(checkArabicAnswer('اتوقع', 'أَتوقع', 'atwagga‘')).toBe(true);
    expect(checkArabicAnswer('على', 'علي')).toBe(true);
    expect(checkArabicAnswer('حلوه', 'حلوة')).toBe(true);
    expect(checkArabicAnswer('توقع', 'أتوقع')).toBe(false);
  });
});
