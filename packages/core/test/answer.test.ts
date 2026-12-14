import { describe, expect, it } from 'vitest';
import { arabicKey, checkAnswer } from '../src/answer.ts';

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
