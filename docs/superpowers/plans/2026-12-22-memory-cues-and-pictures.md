# Memory Cues and Pictures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## What changes for the user

- **Before:** a card holds the Arabic, transliteration, meaning and an example.
- **After:** a word can also have a picture, shown above the prompt on the question side, and a memory cue, shown quietly at the bottom of the answer side.
- Both are optional, and can be added, changed or removed in the app or through ChatGPT.
- Pictures work offline. Photos added offline upload later, without holding up words or reviews.
- Cards without either look the same as today.

**Goal:** Optional memory cues and pictures on words, editable from the phone and ChatGPT.

**Architecture:** The cue is a text field on the card and follows the existing sync. A picture is an unchanging file in private storage; the card holds only its name. A separate `PictureSync` moves files after word sync finishes, because sharing the word sync's run would make new reviews wait for a slow upload.

**Tech Stack:** Expo SDK 58, SQLite, Supabase (Postgres, Storage, Edge Functions on Deno), Vitest, Deno test.

**Spec:** [memory cues and pictures design](../specs/2026-12-22-memory-cues-and-pictures-design.md)

## Global Constraints

- Cue: at most 160 characters. Stored picture: at most 5 MB; JPEG, PNG, WebP or GIF.
- Phone photos: longest side at most 1200 px, saved as JPEG at 0.8 quality.
- Server downloads: https only, public hosts only, at most 3 redirects (each re-checked), 10 seconds.
- `image_file` is a bare file name, `<uuid>.<ext>`. A saved file is never overwritten.
- Bucket `card-images`, private, path `<user id>/<image_file>`.
- Install Expo packages only with `npx expo install`. Read the SDK 58 docs before using an Expo API.
- Speech answers must keep their microphone permission.
- Work on a new branch, `memory-cues-and-pictures`, cut from the current one. The uncommitted Arabic text size change gets its own commit first. No co-author lines.
- Nothing is pushed or deployed without the owner's go-ahead.

## Review Focus

- A picture replaced before the first one uploaded: only the new one uploads (Task 4).
- An upload that succeeded but whose reply was lost: the retry counts as success (Task 4).
- A link to a web page instead of an image: a readable error, and the old picture stays (Task 2).
- A link that redirects to a private address: refused (Task 2).
- A cue of only spaces: treated as no cue, so no empty section appears (Tasks 2 and 3).

## Tasks

### Task 1: Shared fields and database

**Files:** create `supabase/migrations/20261222000000_memory_cues_and_pictures.sql`, `packages/core/src/limits.ts`; modify `packages/core/src/types.ts`, `index.ts`, and the card fixtures in `packages/core/test/queue.test.ts` and `app/test/practiceSession.test.ts`.

**Produces:** `Card.memoryCue: string`, `Card.imageFile: string` (empty means none); `MEMORY_CUE_MAX = 160`, `MAX_IMAGE_BYTES = 5 * 1024 * 1024`, `IMAGE_BUCKET = 'card-images'`.

- [ ] Add the fields and constants, and update the fixtures.
- [ ] Write the migration:
  - `cards.memory_cue` and `cards.image_file`, both `text not null default ''`.
  - The private bucket, with the size limit and the four image types.
  - Select, insert and delete policies on `storage.objects` for `authenticated`, where the bucket is `card-images` and `(storage.foldername(name))[1] = (select auth.uid())::text`. No update policy, since files never change.
- [ ] Run `supabase migration up` locally (not `db reset`, which would wipe local data). Check that a signed-in user can write to their own folder and is refused in another's.
- [ ] Run `npx vitest run` and `npm run typecheck`. Expect both to pass. Commit.

### Task 2: ChatGPT tools

**Files:** create `supabase/functions/mcp/image_download.ts`, `image_download_test.ts`, `word_images.ts`, `word_images_test.ts`; modify `repository.ts`, `supabase_repository.ts`, `service.ts`, `service_test.ts`, `server.ts`, `index.ts`. Move `MemoryRepo` to `memory_repo.ts` so both test files share it.

**Produces:**

```ts
// image_download.ts
export interface DownloadedImage { bytes: Uint8Array; mimeType: string; extension: 'jpg' | 'png' | 'webp' | 'gif' }
export function downloadImage(url: string, fetchFn?: typeof fetch): Promise<DownloadedImage>; // throws KilmaError

// repository.ts
export interface ImageStore { save(file: string, image: DownloadedImage): Promise<void> }
// NewCard gains memoryCue; CardPatch gains memoryCue and imageFile

// word_images.ts
export class WordImages {
  constructor(repo: KilmaRepository, store: ImageStore, download?: typeof downloadImage, newId?: () => string);
  set(cardId: string, url: string): Promise<{ cardId: string; hasImage: true }>;
  remove(cardId: string): Promise<{ cardId: string; hasImage: false }>;
}
```

- [ ] Write failing cue tests in `service_test.ts`:
  - `add_words` trims and stores `memoryCue`; `'   '` is stored as `''`.
  - `update_word` changes it, and `''` removes it. Leaving it out keeps it.
  - `list_words` returns `memoryCue` and `hasImage`.
- [ ] Write failing download tests with a fake `fetch`:
  - A real PNG header is accepted even when the site labels it `text/plain`.
  - An HTML page labelled `image/png` is rejected.
  - `http://`, `localhost`, `127.0.0.1`, `10.0.0.1`, `169.254.169.254` and `[::1]` are rejected without fetching.
  - A redirect to `https://127.0.0.1/` is rejected, as is a fourth redirect.
  - A body over 5 MB is rejected while reading, even with no declared length.
  - A 404 and a timeout each give a `KilmaError`.
- [ ] Write failing `WordImages` tests:
  - `set` saves the file before updating the card, under a new name each time.
  - A failed download or save leaves the card's old `imageFile` in place.
  - `remove` empties `imageFile`. An unknown card id gives a `KilmaError`.
- [ ] Run `deno test --allow-env --allow-read` in `supabase/functions/mcp`. Expect the new tests to fail.
- [ ] Implement. Follow redirects by hand (`redirect: 'manual'`) so each address is checked.
- [ ] Register the tools:
  - `memoryCue` on `add_words` and `update_word`, with `.max(MEMORY_CUE_MAX)`.
  - `set_word_image` with `cardId`, optional `imageUrl` and optional `image`; exactly one of the two is required. Its `_meta` is `{ 'openai/fileParams': ['image'] }`. The `image` object declares `download_url`, `file_id`, `mime_type` and `file_name`, with only the first two required.
  - `remove_word_image` with `cardId`.
  - The `set_word_image` description says the picture shows with the question, so it should suggest the word without containing the written answer.
- [ ] Run the Deno tests. Expect all to pass. Then call each tool against `supabase functions serve` with a public image link and check the stored file. Commit.

### Task 3: Phone storage and word sync

**Files:** modify `app/src/data/schema.ts`, `app/src/data/localStore.ts`, `app/src/sync/syncEngine.ts`; create `app/test/localStore.test.ts`, `app/test/sqliteAdapter.ts` (the expo-sqlite calls the store uses, over Node's built-in `node:sqlite`).

**Produces:** `WordFields.memoryCue?: string`, `WordFields.imageFile?: string`, and on `LocalStore`: `pendingUploads(): Promise<string[]>`, `clearUpload(file: string): Promise<void>`, `imageFilesInUse(): Promise<string[]>`.

- [ ] Write failing tests:
  - Upgrading a database at version 4 keeps its words, gives them empty new fields, and clears `cursor:cards`.
  - `addWord` and `updateWord` save both fields; a cue of spaces is saved as `''`.
  - A new `imageFile` is queued for upload. Saving a word with its picture unchanged queues nothing.
  - Replacing a picture before it uploads leaves only the new file queued.
  - A queued upload makes `hasUnsyncedChanges()` true; `wipe()` empties the queue.
  - `upsertRemote` stores both fields from the server and queues nothing.
- [ ] Run `npx vitest run app/test/localStore.test.ts`. Expect failures.
- [ ] Add the SQLite migration (two columns, `image_uploads (file TEXT PRIMARY KEY NOT NULL)`, delete `cursor:cards`), the store changes, and the two fields in the sync engine's `rowToCard` and `pushCards`.
- [ ] Run the test again. Expect it to pass. Commit.

### Task 4: Picture files and picture sync

**Files:** create `app/src/data/pictureFiles.ts`, `app/src/sync/pictureRemote.ts`, `app/src/sync/pictureSync.ts`, `app/test/pictureSync.test.ts`; modify `app/src/KilmaProvider.tsx`, `app/package.json`, `app/app.json`.

**Produces:**

```ts
// pictureSync.ts
export interface StoredPicture { file: string; savedAt: Date }
export interface PictureFiles {            // the phone's folder; implemented in pictureFiles.ts
  list(): Promise<StoredPicture[]>;
  read(file: string): Promise<ArrayBuffer>;
  download(url: string, file: string): Promise<void>; // to a temporary name, then moved
  delete(file: string): Promise<void>;
}
export interface PictureRemote {           // the bucket; implemented in pictureRemote.ts
  upload(file: string, data: ArrayBuffer): Promise<void>; // "already exists" is success
  signedUrl(file: string): Promise<string>;
  list(): Promise<StoredPicture[]>;       // reads every page
  delete(files: string[]): Promise<void>;
}
export class PictureSync {
  constructor(store: PictureStore, files: PictureFiles, remote: PictureRemote, now?: () => Date);
  sync(): Promise<boolean>;               // true if a picture arrived; concurrent callers share the run
}

// pictureFiles.ts, also used by the screens
export function pictureUri(file: string): string | null;       // null if it isn't on the phone
export function pickPicture(): Promise<string | null>;          // shrunk copy in the cache folder; null if cancelled
export function keepPicture(cacheUri: string): Promise<string>; // moves it to the pictures folder, returns the file name
export function deleteAllPictures(): Promise<void>;
```

`PictureStore` is the slice of `LocalStore` from Task 3, plus `getMeta` and `setMeta`.

- [ ] Write failing tests with in-memory fakes:
  - Queued files upload, then leave the queue. A failed one stays queued, and the others still go.
  - A queued file that no card uses any more is dropped without uploading.
  - Missing pictures download. One failure doesn't stop the rest.
  - Cleanup deletes unused files older than a day, in storage and on the phone. It keeps files in use and files under a day old.
  - Cleanup runs at most once a day, and not when any upload or download in that run failed.
- [ ] Run `npx vitest run app/test/pictureSync.test.ts`. Expect failures.
- [ ] Implement `PictureSync`. Run the test again. Expect it to pass.
- [ ] From `app/`, run `npx expo install expo-image-picker expo-image-manipulator expo-file-system`. In `app.json`:
  - Set the photo permission text to "Shwaya uses the photo you pick as a picture for a word."
  - Turn off the picker's camera permission.
  - Give the picker the existing microphone text instead of turning it off, so speech answers keep working.
- [ ] Implement `pictureFiles.ts` and `pictureRemote.ts`.
- [ ] In the provider, run `PictureSync` only after a word sync that succeeded, and bump `dataVersion` when it returns true. `syncNow` waits for both. `signOut` also deletes the phone's pictures.
- [ ] Run `npx tsc --noEmit` and `npx expo lint` in `app/`. Expect no errors. Commit.

### Task 5: Screens

**Files:** create `app/src/ui/PictureField.tsx`; modify `app/src/ui/WordForm.tsx`, `app/src/ui/Flashcard.tsx`, `app/src/ui/format.ts`, `app/test/format.test.ts`, `app/src/app/add-word.tsx`, `app/src/app/word/[id].tsx`, `app/src/app/practice.tsx`.

**Produces:** `flashcardPictureHeight(cardHeight: number): number` in `format.ts`; a `pictureUri?: string | null` prop on `Flashcard`; `WordForm`'s `onSubmit(word: WordFields, newPictureUri: string | null)`.

- [ ] Write a failing test: `flashcardPictureHeight(500)` is `200`, and `flashcardPictureHeight(299)` is `0`. Implement it as 40% of the card's height, or nothing under 300. Run it and expect a pass.
- [ ] **Form:** "Memory cue (optional)", multi-line, limited to `MEMORY_CUE_MAX`. `PictureField` shows "Add picture", or a preview with Change and Remove. Both are always visible.
- [ ] **Saving:** the screens call `keepPicture` only when saving, then pass the file name to the store. Cancelling the form leaves nothing behind in the pictures folder.
- [ ] **Question side:** the picture above the prompt in both directions, whole (`contentFit="contain"`), with rounded corners. Its accessibility label is "Picture".
- [ ] **Answer side:** a hairline rule, then the cue at 13 px in `colors.textFaint`, at most 4 lines. It is part of the card's spoken label only when flipped.
- [ ] Run the format test, type check and lint. Commit.

### Task 6: Check it end to end and document it

**Files:** modify `README.md`.

- [ ] Run every automated check: `npx vitest run`, the Deno tests, type check, lint. Expect all to pass.
- [ ] Build with `npx expo run:ios` and check against local Supabase:
  - Cards with neither, either and both, in both directions, against today's look for plain cards.
  - A long example with a 160-character cue: nothing is cut off or overlaps.
  - The keyboard open on a card with a picture.
  - A photo added offline shows at once, then uploads after reconnecting.
  - A picture set and removed through the ChatGPT tools reaches the phone.
  - Speech answers still ask for the microphone.
- [ ] Update the README: the tool list, the folder map, and why pictures are unchanging files synced separately from words. Commit.
- [ ] Report the results, ask whether to run a Codex review, and list the release steps for approval: migration, ChatGPT server, app build, then one real try with an attached and a generated image in ChatGPT.
