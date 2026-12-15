# Practice sessions: what to show, in what order

Status: approved 2026-12-15.

## Why

Several sessions on one day started with the same words in the same order. A simulation of four sessions in a day
(40 new words, every third one missed at first) reproduced it: from the second session on, most of each session was
the words already missed, in nearly the same order. Two causes:

1. **"Forgot" then "Got it" rescheduled the word about 30 minutes later.** FSRS-7 schedules in fractions of a day, and
   the app used that time as is, so the word was due, and most overdue, at the next session.
2. **Nothing was shuffled.** Reviews were sorted by exact due time and new words by the time they were added.

## What changes for the user

- Every session has a fresh order. Older overdue words still come first, shuffled within each day.
- A word you get right is finished for the day, even if you missed it first. A missed word keeps coming back, spaced
  out, until you get it.
- 10 new words a day, shared across decks, directions and sessions. "Keep going" gives 10 more at a time.
- In Mixed, a new word's second direction waits until another day.
- Home shows "12 to review · 10 new". Practice shows progress towards finishing.
- A typed answer marked wrong has an "I was right" button.
- History is kept, and there are still two buttons.

## Audit against the standards

| Standard | Before | Now |
|---|---|---|
| Review order is due day, then random (Anki's default): a fixed sequence gives hints | Never shuffled | Shuffled within each day, new seed per session |
| Learned today means next seen tomorrow or later (Anki advises finishing learning steps the same day) | Could be due in 30 minutes | One-day minimum after "Got it" |
| Practise until recalled correctly once per session (successive relearning) | One retry, then dropped | Returns until right |
| Daily limit on new words, so reviews stay manageable | Every unseen word was due | 10 a day |
| Related cards kept apart (Anki's sibling burying) | A new word's directions came back to back | Second new direction waits; due ones are spaced |
| The learner has the last word on the grade | A typed synonym was forced to "Forgot" | "I was right" |
| Evidence-based scheduler, undo, simple grading | FSRS, undo, two buttons | Unchanged |

Sources: [Anki deck options](https://docs.ankiweb.net/deck-options.html),
[Anki studying](https://docs.ankiweb.net/studying.html),
[successive relearning](https://journals.sagepub.com/doi/full/10.1177/09637214221100484).

## Rules, and why

- **Due dates come from the last grade.** "Got it" is due at FSRS's date, but at least 24 hours later. "Forgot" is due
  right away, because it isn't learned until it's recalled. This lives in `replay`, so the phone and ChatGPT agree.
  FSRS's own memory state is untouched; only the date we act on changes.
- **Due by study day, not by minute.** A day runs 4am to 4am local time, like Anki, so late-night practice counts as the
  same day. Anything due later today is ready this morning, unless it was already reviewed today.
- **The shuffle is a seeded ranking.** Each run picks a seed and sorts by a hash of seed and word. Re-planning mid-run,
  for example when words sync in, then keeps the same order and the same new words.
- **New words:** oldest-added day first, shuffled within the day, spread evenly between reviews. Arabic → English comes
  first because recognising a word is the easier step.
- **"Keep going"** offers more new words, then words that aren't due yet. It never repeats a word reviewed today in the
  same direction.

## Approaches considered

1. **Shuffle only.** Smallest, but the same words would still return every session.
2. **Anki's rules without its settings (chosen).** Fixes the cause and keeps the app simple.
3. **Full Anki parity.** Configurable steps, limits and four buttons: settings this app exists to avoid.

## Not included

- A setting for the daily number; it is `NEW_PER_DAY` in `packages/core/src/queue.ts`.
- A daily cap on reviews, and random "fuzz" on intervals (the phone and ChatGPT must compute the same dates).
- ChatGPT doesn't know the phone's timezone, so its review count uses the exact time. It can be lower than Home's until
  later in the day. It reports all unseen words as new, without the daily limit.
