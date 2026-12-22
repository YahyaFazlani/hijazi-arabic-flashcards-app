import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { KilmaError } from './errors.ts';
import type { DownloadedImage } from './image_download.ts';
import { MemoryRepo } from './memory_repo.ts';
import { KilmaService } from './service.ts';
import { WordImages } from './word_images.ts';

const PICTURE: DownloadedImage = { bytes: new Uint8Array([1]), mimeType: 'image/png', extension: 'png' };
const LINK = 'https://pics.example.com/a.png';

async function setup(options: { download?: () => Promise<DownloadedImage>; save?: () => Promise<void> } = {}) {
  const repo = new MemoryRepo();
  const { created } = await new KilmaService(repo, repo.id).addWords('Food', [{ arabic: 'جوعان', english: 'hungry' }]);
  const saved: string[] = [];
  /** What the card pointed at when each file was saved. */
  const cardAtSave: string[] = [];
  const store = {
    save: (file: string) => {
      saved.push(file);
      cardAtSave.push(repo.cards[0]!.imageFile);
      return options.save?.() ?? Promise.resolve();
    },
  };
  const images = new WordImages(repo, store, options.download ?? (() => Promise.resolve(PICTURE)), repo.id);
  return { repo, images, saved, cardAtSave, cardId: created[0]!.id };
}

Deno.test('set saves the file, then points the card at it, under a new name each time', async () => {
  const { repo, images, saved, cardAtSave, cardId } = await setup();
  assertEquals(await images.set(cardId, LINK), { cardId, hasImage: true });
  const first = repo.cards[0]!.imageFile;
  await images.set(cardId, LINK);
  assertEquals(saved, [first, repo.cards[0]!.imageFile]);
  assertEquals(cardAtSave, ['', first]);
  assertEquals(new Set(saved).size, 2);
  assertEquals(saved.every((f) => /^[0-9a-f-]{36}\.png$/.test(f)), true);
});

Deno.test('a failed download or save leaves the old picture in place', async () => {
  const failures = [
    { download: () => Promise.reject(new KilmaError('bad link')) },
    { save: () => Promise.reject(new Error('storage down')) },
  ];
  for (const failure of failures) {
    const { repo, images, cardId } = await setup(failure);
    repo.cards[0]!.imageFile = 'old.png';
    await assertRejects(() => images.set(cardId, LINK));
    assertEquals(repo.cards[0]!.imageFile, 'old.png');
  }
});

Deno.test('remove takes the picture off the card', async () => {
  const { repo, images, cardId } = await setup();
  await images.set(cardId, LINK);
  assertEquals(await images.remove(cardId), { cardId, hasImage: false });
  assertEquals(repo.cards[0]!.imageFile, '');
});

Deno.test('an unknown word is a readable error and downloads nothing', async () => {
  let downloads = 0;
  const { repo, images } = await setup({ download: () => { downloads++; return Promise.resolve(PICTURE); } });
  await assertRejects(() => images.set(repo.id(), LINK), KilmaError);
  await assertRejects(() => images.remove(repo.id()), KilmaError);
  assertEquals(downloads, 0);
});
