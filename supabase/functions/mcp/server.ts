import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { MEMORY_CUE_MAX } from '@kilma/core';
import { z } from 'zod';
import { KilmaError } from './errors.ts';
import type { KilmaService } from './service.ts';
import type { WordImages } from './word_images.ts';

const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
});

/** Runs a use-case; a KilmaError becomes a tool error ChatGPT can read and act on. Anything else stays a server error. */
async function run(useCase: () => Promise<unknown>) {
  try {
    return json(await useCase());
  } catch (e) {
    if (e instanceof KilmaError) return { content: [{ type: 'text' as const, text: e.message }], isError: true };
    throw e;
  }
}

const word = z.object({
  arabic: z.string().min(1).describe('The Hijazi word or phrase in Arabic script, as it is said in Hijazi (e.g. مالي خلق).'),
  translit: z.string().optional().describe('Latin transliteration of the Hijazi pronunciation (e.g. māli khulg).'),
  english: z.string().min(1).describe('The main English meaning, shown on the back of the card.'),
  exampleAr: z.string().optional().describe('A short natural Hijazi example sentence in Arabic script.'),
  exampleEn: z.string().optional().describe('English translation of the example sentence.'),
  acceptedAnswers: z.array(z.string()).optional().describe(
    'Other English answers that should count as correct when the learner types or says the meaning: short forms and synonyms (e.g. for "I got embarrassed": "embarrassed", "I was embarrassed").',
  ),
  memoryCue: z.string().max(MEMORY_CUE_MAX).optional().describe(
    'A short memory cue, shown under the answer once it is revealed: a mnemonic, a related word, a shared root or an ' +
    'association (e.g. "Same root as جوع, hunger"). One idea, at most 160 characters.',
  ),
});

/** How ChatGPT hands over a file from the chat. The field names and which are required are fixed by OpenAI. */
const chatFile = z.object({
  download_url: z.string(),
  file_id: z.string(),
  mime_type: z.string().optional(),
  file_name: z.string().optional(),
});

/** Registers Shwaya's tools. A new server per request keeps the function stateless. */
export function createMcpServer(service: KilmaService, images: WordImages): McpServer {
  const server = new McpServer({ name: 'kilma', version: '0.3.0' });

  server.registerTool('add_words', {
    title: 'Add Hijazi words to Shwaya',
    description:
      'Adds Hijazi Arabic vocabulary cards to a Shwaya deck (created if it does not exist). Use when the user asks to add words, ' +
      'or after asking the user first when you notice a word they did not know. Call list_words first to avoid duplicates; ' +
      'duplicates are skipped anyway. Always fill acceptedAnswers with a few short alternative English meanings.',
    inputSchema: { deck: z.string().min(1).describe('Deck name, e.g. "Food and ordering".'), words: z.array(word).min(1).max(200) },
  }, async ({ deck, words }) => run(() => service.addWords(deck, words)));

  server.registerTool('list_words', {
    title: 'List words in Shwaya',
    description: 'Lists cards already in Shwaya, newest first: id, deck, Arabic, transliteration, English, example sentence, accepted answers, ' +
      'memory cue, whether it has a picture, and date added. Use it to avoid adding duplicates and to find card ids for the other tools.',
    inputSchema: {
      deck: z.string().optional().describe('Only this deck.'),
      search: z.string().optional().describe('Match Arabic, transliteration or English.'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ deck, search }) => run(() => service.listWords(deck, search)));

  server.registerTool('list_decks', {
    title: 'List Shwaya decks',
    description: 'Lists the decks with how many words each has and how many are due for review or still new (never ' +
      'practised), separately for Arabic → English and English → Arabic. The app introduces 10 new words a day.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => run(() => service.listDecks()));

  server.registerTool('update_word', {
    title: 'Edit a word in Shwaya',
    description:
      'Changes a card: fix the Arabic, transliteration, meaning, example or memory cue, replace its accepted answers, or move it to ' +
      'another deck (created if needed). Only the fields you pass change. Review history is kept. Get the id from list_words.',
    inputSchema: {
      cardId: z.string().uuid(),
      arabic: word.shape.arabic.optional(),
      translit: word.shape.translit,
      english: word.shape.english.optional(),
      exampleAr: word.shape.exampleAr,
      exampleEn: word.shape.exampleEn,
      acceptedAnswers: word.shape.acceptedAnswers.describe(
        'Replaces the other accepted English answers. The main meaning is always accepted.',
      ),
      memoryCue: word.shape.memoryCue.describe('A short memory cue shown under the answer, at most 160 characters. An empty string removes it.'),
      deck: z.string().min(1).optional().describe('Move the word to this deck.'),
    },
  }, (input) => run(() => service.updateWord(input)));

  server.registerTool('set_word_image', {
    title: 'Set the picture of a word in Shwaya',
    description:
      'Gives a card a picture, replacing any it has. Shwaya keeps its own copy. Pass either image (a picture from this chat) ' +
      'or imageUrl (a direct https link to an image file), not both. JPEG, PNG, WebP or GIF, up to 5 MB. The picture shows ' +
      'with the question, before the answer, so choose one that suggests the word without the answer written in it. ' +
      'Get the id from list_words.',
    inputSchema: {
      cardId: z.string().uuid(),
      image: chatFile.optional().describe('A picture from this chat.'),
      imageUrl: z.string().optional().describe('A direct https link to an image file, not to a web page.'),
    },
    _meta: { 'openai/fileParams': ['image'] },
  }, ({ cardId, image, imageUrl }) => run(() => {
    const url = image?.download_url ?? imageUrl;
    if (!url || (image && imageUrl)) throw new KilmaError('Pass either image or imageUrl, and only one of them.');
    return images.set(cardId, url);
  }));

  server.registerTool('remove_word_image', {
    title: 'Remove the picture of a word in Shwaya',
    description: 'Takes the picture off a card. The word and its progress stay as they are. Get the id from list_words.',
    inputSchema: { cardId: z.string().uuid() },
    annotations: { idempotentHint: true },
  }, ({ cardId }) => run(() => images.remove(cardId)));

  server.registerTool('delete_words', {
    title: 'Delete words from Shwaya',
    description:
      'Permanently deletes cards and their review history from Shwaya, on the phone too. Only use it when the user asks ' +
      'to remove words. Get ids from list_words.',
    inputSchema: { cardIds: z.array(z.string().uuid()).min(1).max(200) },
    annotations: { destructiveHint: true },
  }, ({ cardIds }) => run(() => service.deleteWords(cardIds)));

  server.registerTool('rename_deck', {
    title: 'Rename a Shwaya deck',
    description: 'Renames a deck. Its words and progress stay as they are.',
    inputSchema: {
      from: z.string().min(1).describe('Current deck name.'),
      to: z.string().min(1).describe('New deck name.'),
    },
    annotations: { idempotentHint: true },
  }, ({ from, to }) => run(() => service.renameDeck(from, to)));

  server.registerTool('delete_deck', {
    title: 'Delete a Shwaya deck',
    description:
      'Permanently deletes a deck with all its words and their review history, on the phone too. Only use it when the ' +
      'user asks for it. To keep the words, move them with update_word first.',
    inputSchema: { deck: z.string().min(1).describe('Deck name.') },
    annotations: { destructiveHint: true },
  }, ({ deck }) => run(() => service.deleteDeck(deck)));

  server.registerTool('get_progress', {
    title: 'Get Shwaya review progress',
    description:
      'Returns the FSRS memory state of each card in both directions: arabicToEnglish (recognising the Arabic) and ' +
      'englishToArabic (producing the Arabic), each with due date, stability, difficulty, reps, lapses and last review. ' +
      'High lapses or low stability means a weak word. Use it to find words to quiz the user on or to build sentences around.',
    inputSchema: { deck: z.string().optional().describe('Only this deck.') },
    annotations: { readOnlyHint: true },
  }, async ({ deck }) => run(() => service.getProgress(deck)));

  server.registerTool('log_reviews', {
    title: 'Log quiz results to Shwaya',
    description:
      'Records how the user did when you quizzed them on Shwaya cards in chat, so those cards reschedule in the app. ' +
      'Use "got_it" if they knew it and "forgot" if not. Set direction to "en_ar" when you gave the English and they ' +
      'had to say the Hijazi Arabic; the default "ar_en" is for giving the Arabic and asking the meaning. ' +
      'Use card ids from list_words or get_progress.',
    inputSchema: {
      reviews: z.array(z.object({
        cardId: z.string().uuid(),
        grade: z.enum(['forgot', 'got_it']),
        reviewedAt: z.string().datetime().optional().describe('ISO time; defaults to now.'),
        direction: z.enum(['ar_en', 'en_ar']).optional().describe('Which way you quizzed. Defaults to ar_en.'),
      })).min(1).max(200),
    },
  }, async ({ reviews }) => run(() => service.logReviews(reviews)));

  return server;
}
