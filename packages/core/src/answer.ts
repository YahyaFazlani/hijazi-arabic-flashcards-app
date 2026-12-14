const STOP_WORDS = new Set(['i', 'im', 'to', 'a', 'an', 'the', 'my', 'me', 'be', 'is', 'am', 'are', 'was', 'got', 'get', 'feel', 'felt']);
const NEGATIONS = new Set(['not', 'no', 'never', 'dont', 'didnt', 'cant', 'wont', 'isnt']);

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contentWords(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/** Allows one typo for words of 5+ letters. */
function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= 1;
}

/**
 * Offline meaning check. Right if the answer's content words all appear in one accepted
 * answer ("embarrassed" for "I got embarrassed"), allowing a one-letter typo per word.
 */
export function checkAnswer(input: string, acceptedAnswers: readonly string[]): boolean {
  const given = contentWords(input);
  if (given.length === 0) return false;
  return acceptedAnswers.some((accepted) => {
    const target = contentWords(accepted);
    if (target.length === 0) return normalize(input) === normalize(accepted);
    const dropsNegation = target.some((t) => NEGATIONS.has(t)) && !given.some((g) => NEGATIONS.has(g));
    return !dropsNegation && given.every((g) => target.some((t) => wordsMatch(g, t)));
  });
}

/** Key used to detect duplicate cards: Arabic without diacritics, tatweel or spacing differences. */
export function arabicKey(arabic: string): string {
  return arabic
    .normalize('NFC')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
