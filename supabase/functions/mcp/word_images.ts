import { KilmaError } from './errors.ts';
import { downloadImage } from './image_download.ts';
import type { ImageStore, KilmaRepository } from './repository.ts';

export interface WordImageResult { cardId: string; hasImage: boolean }

/** Setting and removing a word's picture. The phone deletes files no card uses any more, so nothing is deleted here. */
export class WordImages {
  constructor(
    private readonly repo: KilmaRepository,
    private readonly store: ImageStore,
    private readonly download: typeof downloadImage = downloadImage,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  /** Keeps our own copy of the picture. The card changes last, so any failure leaves its old picture in place. */
  async set(cardId: string, url: string): Promise<WordImageResult> {
    await this.requireCard(cardId);
    const image = await this.download(url);
    const file = `${this.newId()}.${image.extension}`;
    await this.store.save(file, image);
    await this.repo.updateCard(cardId, { imageFile: file });
    return { cardId, hasImage: true };
  }

  async remove(cardId: string): Promise<WordImageResult> {
    await this.requireCard(cardId);
    await this.repo.updateCard(cardId, { imageFile: '' });
    return { cardId, hasImage: false };
  }

  private async requireCard(cardId: string): Promise<void> {
    const [card] = await this.repo.getCards([cardId]);
    if (!card) throw new KilmaError(`No word with id ${cardId}. Use list_words to find the right id.`);
  }
}
