# Shwaya

A Hijazi Arabic flashcard app: open it, tap **Yalla** and work through today's words. FSRS schedules cards behind the scenes. Words come in from ChatGPT through an MCP server. See the Kilma PRD and the "Hijazi flashcards, simple" design.

The app was first called Kilma. The bundle id, slug, URL scheme, local database and package names still say `kilma`: changing them would break EAS and TestFlight or lose the words saved on the phone.

## Why it's built this way

- **One shared core (`packages/core`).** The phone and ChatGPT have to agree on exactly two things: what's due next (FSRS) and what counts as a right answer. So that logic lives in one pure TypeScript package. The Expo app and the Deno edge function both import it, and one test suite covers it.
- **Reviews are the record; FSRS state is derived.** Every grade is an append-only review row with a UUID made where the review happened (the phone or ChatGPT). Each card's state comes from replaying its log. That makes sync a simple union of logs, so app and ChatGPT reviews never overwrite each other. The phone caches state in `card_state` only for speed. The one exception is **Undo** in practice, which deletes the review it takes back.
- **Each direction is its own card.** Every review records whether it asked Arabic → English or English → Arabic, and each direction replays its own log into its own schedule (like reverse cards in Anki). Recognising a word and producing it are different skills, so getting one right says little about the other. Practice asks one direction or both mixed; the phone remembers the choice, and Home's counts follow it. Reviews logged before directions existed count as Arabic → English.
- **A session is today's plan, freshly shuffled.** FSRS says which day a word is due; the app shuffles within each day, adds at most 10 new words a day, and repeats a missed word until you get it. A word you got is finished until at least tomorrow, so a second session never replays the first. The rules and the standards behind them are in [the practice session design](docs/superpowers/specs/2026-12-15-practice-sessions-design.md).
- **Deletes leave tombstones.** Sync pulls rows changed since a cursor, so a plain delete would be invisible to the other side. A trigger writes every delete (cascades included) to `deletions`, and the phone pulls those *first* on each sync, so nothing it still holds points at a row that's gone. Rows stay hard-deleted, which keeps the unique constraints simple: a deleted word can be added again. Phone-side deletes wait in `pending_deletes` until sync removes them on the server.
- **The phone is offline-first.** The app reads only from SQLite. A review is saved locally, with its new state, before the next card shows. Sync runs quietly on launch, when the app returns to the foreground, when the network reconnects, and a few seconds after a review. The app never shows that it's syncing.
- **Pictures are files that never change, synced after words.** A card holds only a file name; the file lives in a private storage bucket, with a copy on the phone so practice works offline. A new picture is a new name, so no cache shows an old one. Pictures move in their own step after words and reviews, because a slow photo should never hold up a review. Once a day the phone deletes files that neither the server's cards nor its own use. Deleting can't be undone, so files under a day old always stay.
- **Only extras changed on the phone are uploaded.** An edited word is sent whole, except its memory cue and picture. ChatGPT may have set those since the phone last synced, and sending the phone's empty copy would erase them.
- **The MCP server is a Supabase Edge Function.** It sits on the same platform as the database, so there's nothing extra to host. For now ChatGPT authenticates with a long secret in the URL path. The server checks it in constant time and acts as the single owner using the service role. OAuth can come later.

```
packages/core/            FSRS replay, daily plan and queue, offline answer check (Vitest)
supabase/migrations/      tables + RLS (reviews are insert-only), private picture bucket
supabase/functions/mcp/   index.ts (HTTP + token) → server.ts (tools) → service.ts, word_images.ts (use-cases) → supabase_repository.ts, supabase_image_store.ts
app/src/data/             SQLite schema + LocalStore, picture files
app/src/sync/             Supabase client, SyncEngine (words, reviews), PictureSync (picture files)
app/src/practice/         PracticeSession (one run: repeats misses, progress, undo)
app/src/app/              screens: Home, Practice, Type or say it, Your words, Add a word, Word, Deck, Settings, Sign in
app/src/ui/               Flashcard (3D flip card), WordForm, PictureField, shared components
scripts/seed-dev.mts       local-only test user + the design's sample cards
```

## Local development

Prerequisites: Node 24, Docker, Deno, Xcode, the Supabase CLI (`brew install supabase/tap/supabase`).

```bash
npm install
```

```bash
supabase start
```

```bash
cp .env.example .env.local   # fill SUPABASE_SERVICE_ROLE_KEY from `supabase status`
node --env-file=.env.local scripts/seed-dev.mts
```

```bash
cp supabase/functions/.env.example supabase/functions/.env   # token from `openssl rand -hex 32`, owner id from the seed output
supabase functions serve --no-verify-jwt mcp
```

```bash
cd app && cp .env.example .env   # fill the publishable key from `supabase status`
LANG=en_US.UTF-8 npx expo run:ios
```

Sign in with the dev account from `.env.example`. Speech needs a development build (not Expo Go), and on-device recognition may not work in the simulator.

### Tests

```bash
npx vitest run   # core rules, practice runs, phone storage and sync
```

```bash
cd supabase/functions/mcp && deno test --allow-env --allow-read
```

```bash
cd app && npx tsc --noEmit && npx expo lint
```

## Production

1. Create the Supabase project, then link it and push the schema:
   ```bash
   supabase link --project-ref <ref>
   ```
   ```bash
   supabase db push
   ```
2. Create your account in the dashboard under Auth → Users → Add user, with your own email and password. Copy its user id.
3. Set the function secrets and deploy:
   ```bash
   supabase secrets set MCP_SECRET_TOKEN=$(openssl rand -hex 32) KILMA_OWNER_USER_ID=<your user id>
   ```
   ```bash
   supabase functions deploy --no-verify-jwt mcp
   ```
4. Put the project URL and publishable key in `app/.env` and build the app.

## Connect ChatGPT

1. In ChatGPT, open Settings → Apps & Connectors → Advanced and turn on Developer mode.
2. Create a connector:
   - Name: **Shwaya**.
   - URL: `https://<ref>.supabase.co/functions/v1/mcp/<MCP_SECRET_TOKEN>`.
   - Authentication: **No authentication**. The token in the URL is the secret, so treat the URL like a password.
3. Try "Move جوعان to my Feelings deck", "Delete the Family deck", or "Add these 5 words to my Food and ordering deck: …" or "Which Shwaya words do I keep forgetting? Quiz me and log the results."

Tools: `add_words`, `list_words`, `list_decks`, `update_word`, `set_word_image`, `remove_word_image`, `delete_words`, `rename_deck`, `delete_deck`, `get_progress`, `log_reviews`. The delete tools are marked destructive, so ChatGPT asks before using them. `log_reviews` takes a `direction` (`ar_en` by default, `en_ar` for English → Arabic quizzes), and `get_progress` and `list_decks` report each direction separately. `add_words` and `update_word` take a `memoryCue` (up to 160 characters, shown under the answer). `set_word_image` takes a link or a picture from the chat, and the server keeps its own copy. After changing tools, refresh the connector in ChatGPT so it sees them.
