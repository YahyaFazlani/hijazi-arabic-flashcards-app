# Memory cues and pictures

Status: draft, waiting for approval. Items marked *(call)* are the builder's proposals, not something the owner decided.

## What changes for the user

**Before:** a card holds the Arabic, transliteration, meaning and an example.

**After:**

- A word can have a **picture**. It shows on the question side, above the prompt, whichever way practice asks.
- A word can have a **memory cue**: a mnemonic, a related word, a shared root or a short association. It shows in small, muted text at the bottom of the answer side, so it's only seen after the answer is revealed.
- Both are optional. A card without them looks exactly as it does today.
- Both can be added, changed and removed in the app (Add a word, Edit word) and through ChatGPT. In ChatGPT a picture can be a link, or a file from the chat if ChatGPT passes it on.
- Pictures work offline, like everything else in practice.

```
     question side                 answer side
┌──────────────────────┐    ┌──────────────────────┐
│                      │    │        جوعان         │
│     [ picture ]      │    │        jōʿān         │
│                      │    │          ──          │
│        جوعان         │    │        hungry        │
│                      │    │    أنا جوعان مرة     │
│                      │    │   I'm very hungry    │
│                      │    │ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ │
│     Tap to flip      │    │ Same root as جوع     │
└──────────────────────┘    └──────────────────────┘
```

## Why

The cue reinforces recall right after the answer is revealed. The picture is part of the prompt, by the owner's decision.

Consequence of that decision: on Arabic → English cards, a literal picture hints at the meaning. "Got it" then means "got it with the picture", and the word is scheduled on that basis.

## Goals and non-goals

- **Goals:** cue and picture editable from both sides; full offline use; words and reviews never wait on a picture.
- **Non-goals** *(call)*: several pictures per word, taking photos in the app, a cropping tool, pictures in the word list, and searching by cue.
- **Failure would be:** practice slowing down or showing broken-image boxes, a picture problem blocking sync of reviews, or a cleanup deleting a picture still in use.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Private file storage plus a copy on the phone** (chosen by the owner) | Offline, light word sync. Most work: upload, download and cleanup. |
| B. Save only the link | Least work. No offline pictures, dead links break cards, ChatGPT's temporary links may expire. |
| C. Picture data in the database | Simple deletes and offline. The database and its backups grow quickly. |

A fits because the phone is offline-first: practice only ever reads what is already on the device.

## Design

### Data

- Cards gain `memory_cue` (text, default empty) and `image_file` (text, default empty), in Postgres, SQLite and the core `Card` type.
- `image_file` is a file name only (`<uuid>.<ext>`). The phone's document folder can move between app updates, so full paths are never stored.
- **A file never changes once saved.** Replacing a picture means a new name. No cache can then show an old picture, and neither side can overwrite the other's file.
- A private `card-images` bucket, created in a migration, holds `<user id>/<image_file>`. Policies limit each user to their own folder. The bucket accepts JPEG, PNG, WebP and GIF, up to 5 MB.
- The SQLite migration also clears the saved cards sync position, so cues and pictures added through ChatGPT before the app was updated are pulled again.
- Older app builds don't send the new fields, so they can't erase them.

### Sync

1. Words and reviews sync first, exactly as today.
2. Then pictures: upload those waiting on the phone, then download any the phone is missing.
3. A picture failure is logged and retried at the next sync. It never fails the sync of words or reviews.

Pictures waiting to upload are listed in a small local table. They count as unsynced changes, so signing out warns about them. Signing out also deletes the phone's picture files.

**Cleanup** *(call)*: at most once a day, after a fully successful sync, the phone removes stored files that no card uses and that are more than a day old. One sweep covers replaced pictures, deleted words, deleted decks and half-finished uploads. The one-day wait protects a file whose card hasn't arrived yet.

### App

- **Form:** a "Memory cue (optional)" field, and an "Add picture" button that becomes a preview with Change and Remove. Neither is hidden behind the "+ Example and other answers" toggle.
- **Picking:** from the photo library, without cropping. The phone shrinks the photo to at most 1200 px on its longest side and saves it as JPEG.
- **Question side:** the whole picture, uncropped, with rounded corners, at up to about 40% of the card's height. It is left out when the card gets very small, such as with the keyboard open, so the prompt always stays readable.
- **Answer side:** a hairline rule, then the cue in small muted text that handles mixed Arabic and English.
- **Cue length** *(call)*: 160 characters, enforced in the form and the ChatGPT tools, so it fits the fixed-size card.
- **Missing file:** the card shows without a picture. No placeholder.
- **Screen readers:** the cue is read with the answer. The picture is announced as "Picture", without giving away the meaning.
- `expo-image-picker`, `expo-image-manipulator` and `expo-file-system` are installed with `npx expo install`. The picker's microphone setting must not remove the microphone permission that speech answers need.
- The iOS photo permission text in `app.json` says the app doesn't use photos. It changes to say Shwaya uses the photo you pick for a word.

### ChatGPT tools

- `add_words` and `update_word` accept `memoryCue`. An empty value in `update_word` removes it.
- `list_words` returns `memoryCue` and `hasImage`.
- New `set_word_image`: a card id plus either `imageUrl` or an attached `image` file. Replaces any existing picture.
- New `remove_word_image`: a card id.

Pictures have their own tool because ChatGPT documents file inputs only as top-level fields, not inside a list of words. It also means a failed picture never stops a word from being added.

The server downloads the picture and stores its own copy, then updates the card. If anything fails, the card keeps what it had and ChatGPT gets a readable reason. Downloads are limited to https, public host names, a few redirects (each checked again), 10 seconds and 5 MB. The file type is checked from the content, not from what the site claims.

## Open risk

OpenAI documents file inputs for tools, but not whether they cover images ChatGPT generates, or connectors without sign-in like this one. This needs one real try in ChatGPT after deployment. Links don't depend on it.

## Testing

- **Automated:** cue and picture rules in the MCP service (add, change, remove, bad link, wrong type, too large, failed download keeps the old picture); picture sync (offline add, retry, failure doesn't block reviews, cleanup keeps files in use or recent); type check and lint.
- **By eye in the simulator:** cards with neither, either and both; long example plus long cue; both directions; keyboard open; adding a picture offline.

## Release

Order: database migration, then the ChatGPT server, then a new app build. The build is required because the picture picker includes native code. Each production step waits for the owner's go-ahead. The README's tool list and architecture notes are updated with the code.
