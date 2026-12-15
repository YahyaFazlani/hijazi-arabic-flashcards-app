# Practice Sessions Implementation Plan

**Goal:** Varied, finishable practice sessions that follow spaced-repetition standards.
**Architecture:** Selection rules are pure functions in `packages/core`; `PracticeSession` runs the queue; screens display it.
**Spec:** [practice sessions design](../specs/2026-12-15-practice-sessions-design.md)

## Constraints

- No server schema change. Reviews stay the record; the phone's `card_state` is rebuilt from them.
- `NEW_PER_DAY = 10`, `DAY_STARTS_AT = 4` (local hour), `RETRY_GAP = 5`.

## Review focus

- Session left right after "Forgot": the word is in the next session.
- Words syncing in mid-run: the card on screen, order and chosen new words stay put.
- Undo after a miss, and after the run has finished.
- A one-word deck: a miss brings the same word straight back.
- A tiny deck switched to the other direction the same day: "Keep going" still offers its words.

## Tasks

- [x] **1. Scheduling** (`core/src/scheduling.ts`, `types.ts`): clamp due dates in `replay`; add `CardState.firstReview`.
- [x] **2. Selection** (`core/src/studyDay.ts`, `queue.ts`): `studyDay`, `isNew`, `isDue`, `planToday`, `todayQueue`, `extraItems`.
- [x] **3. Phone store** (`app/src/data`): migration for `first_review`, full replay once, `todaySummary`.
- [x] **4. Run** (`app/src/practice/practiceSession.ts`): repeat until right, progress, `keepGoing`; tests in `app/test`.
- [x] **5. Screens:** Home, Practice, Deck; "Next" labels by calendar day.
- [x] **6. ChatGPT** (`supabase/functions/mcp`): `list_decks` reports `review` and `new` separately.
- [x] **7. Verify:** core, run and Deno tests, typecheck, lint, simulator; README.
