import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { KilmaService } from './service.ts';

const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
});

const word = z.object({
  arabic: z.string().min(1).describe('The Hijazi word or phrase in Arabic script, as it is said in Hijazi (e.g. مالي خلق).'),
  translit: z.string().optional().describe('Latin transliteration of the Hijazi pronunciation (e.g. māli khulg).'),
  english: z.string().min(1).describe('The main English meaning, shown on the back of the card.'),
  exampleAr: z.string().optional().describe('A short natural Hijazi example sentence in Arabic script.'),
  exampleEn: z.string().optional().describe('English translation of the example sentence.'),
  acceptedAnswers: z.array(z.string()).optional().describe(
    'Other English answers that should count as correct when the learner types or says the meaning: short forms and synonyms (e.g. for "I got embarrassed": "embarrassed", "I was embarrassed").',
  ),
});

/** Registers Kilma's four tools. A new server per request keeps the function stateless. */
export function createMcpServer(service: KilmaService): McpServer {
  const server = new McpServer({ name: 'kilma', version: '0.1.0' });

  server.registerTool('add_words', {
    title: 'Add Hijazi words to Kilma',
    description:
      'Adds Hijazi Arabic vocabulary cards to a Kilma deck (created if it does not exist). Use when the user asks to add words, ' +
      'or after asking the user first when you notice a word they did not know. Call list_words first to avoid duplicates; ' +
      'duplicates are skipped anyway. Always fill acceptedAnswers with a few short alternative English meanings.',
    inputSchema: { deck: z.string().min(1).describe('Deck name, e.g. "Food and ordering".'), words: z.array(word).min(1).max(200) },
  }, async ({ deck, words }) => json(await service.addWords(deck, words)));

  server.registerTool('list_words', {
    title: 'List words in Kilma',
    description: 'Lists cards already in Kilma, newest first, with their deck and date added. Use it to avoid adding duplicates.',
    inputSchema: {
      deck: z.string().optional().describe('Only this deck.'),
      search: z.string().optional().describe('Match Arabic, transliteration or English.'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ deck, search }) => json(await service.listWords(deck, search)));

  server.registerTool('get_progress', {
    title: 'Get Kilma review progress',
    description:
      'Returns the FSRS memory state of each card: due date, stability, difficulty, reps, lapses and last review. ' +
      'High lapses or low stability means a weak word. Use it to find words to quiz the user on or to build sentences around.',
    inputSchema: { deck: z.string().optional().describe('Only this deck.') },
    annotations: { readOnlyHint: true },
  }, async ({ deck }) => json(await service.getProgress(deck)));

  server.registerTool('log_reviews', {
    title: 'Log quiz results to Kilma',
    description:
      'Records how the user did when you quizzed them on Kilma cards in chat, so those cards reschedule in the app. ' +
      'Use "got_it" if they knew the meaning and "forgot" if not. Use card ids from list_words or get_progress.',
    inputSchema: {
      reviews: z.array(z.object({
        cardId: z.string().uuid(),
        grade: z.enum(['forgot', 'got_it']),
        reviewedAt: z.string().datetime().optional().describe('ISO time; defaults to now.'),
      })).min(1).max(200),
    },
  }, async ({ reviews }) => json(await service.logReviews(reviews)));

  return server;
}
