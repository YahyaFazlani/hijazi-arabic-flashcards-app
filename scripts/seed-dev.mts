/**
 * Local development only: creates the test user and the four cards from the design.
 * Run after `supabase start`:  node --env-file=.env.local scripts/seed-dev.mts
 * Uses the Auth admin API (the designed way to create users), not SQL against auth.users.
 */
import { createClient } from '@supabase/supabase-js';
import { arabicKey } from '../packages/core/src/index.ts';

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing ${k} (see .env.example)`);
  return v;
};

const url = need('SUPABASE_URL');
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error('seed-dev only runs against a local Supabase');
const admin = createClient(url, need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const email = need('KILMA_DEV_EMAIL');
const password = need('KILMA_DEV_PASSWORD');

const { data: list } = await admin.auth.admin.listUsers();
let user = list?.users.find((u) => u.email === email);
if (!user) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  user = data.user;
}

const decks = ['Feelings', 'Everyday phrases', 'Food and ordering', 'Family'];
const { data: deckRows, error: deckError } = await admin.from('decks')
  .upsert(decks.map((name) => ({ user_id: user.id, name })), { onConflict: 'user_id,name' })
  .select();
if (deckError) throw deckError;
const feelings = deckRows.find((d) => d.name === 'Feelings')!;

const cards = [
  { arabic: 'انحرجت', translit: 'inḥarajt', english: 'I got embarrassed', example_ar: 'انحرجت لما نسيت اسمها', example_en: 'I got embarrassed when I forgot her name.', accepted_answers: ['I got embarrassed', 'embarrassed', 'I was embarrassed'] },
  { arabic: 'مالي خلق', translit: 'māli khulg', english: "I'm not in the mood", example_ar: 'مالي خلق أطلع اليوم', example_en: "I'm not in the mood to go out today.", accepted_answers: ["I'm not in the mood", 'not in the mood', "I don't feel like it"] },
  { arabic: 'أتوقع', translit: 'atwagga‘', english: 'I expect / I think', example_ar: 'أتوقع بيتأخر', example_en: "I think he'll be late.", accepted_answers: ['I expect', 'I think', 'I guess'] },
  { arabic: 'ارتحت', translit: 'irtaḥt', english: 'I felt relieved', example_ar: 'ارتحت لما خلصت', example_en: 'I felt relieved when I finished.', accepted_answers: ['I felt relieved', 'relieved', 'I was relieved'] },
];
const { error: cardError } = await admin.from('cards').upsert(
  cards.map((c) => ({ ...c, user_id: user.id, deck_id: feelings.id, arabic_key: arabicKey(c.arabic), source: 'chatgpt' })),
  { onConflict: 'user_id,arabic_key', ignoreDuplicates: true },
);
if (cardError) throw cardError;

console.log(`Seeded ${cards.length} cards in ${decks.length} decks for the dev user. KILMA_OWNER_USER_ID=${user.id}`);
