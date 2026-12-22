import type { LocalStore } from '../data/localStore';

const DAY_MS = 24 * 60 * 60 * 1000;
const LAST_CLEANUP_KEY = 'pictures_cleaned_at';

export interface StoredPicture { file: string; savedAt: Date }

/** The phone's pictures folder. */
export interface PictureFiles {
  list(): Promise<StoredPicture[]>;
  read(file: string): Promise<ArrayBuffer>;
  /** All or nothing: a download that breaks off leaves no half file behind. */
  download(url: string, file: string): Promise<void>;
  delete(file: string): Promise<void>;
}

/** The signed-in user's folder in private storage. */
export interface PictureRemote {
  /** Uploading a file that is already there counts as success, so retries are safe. */
  upload(file: string, data: ArrayBuffer): Promise<void>;
  signedUrl(file: string): Promise<string>;
  list(): Promise<StoredPicture[]>;
  delete(files: string[]): Promise<void>;
  /** Every picture the server's cards use. Rejects if the server can't be asked. */
  inUse(): Promise<string[]>;
}

export type PictureStore = Pick<LocalStore, 'pendingUploads' | 'clearUpload' | 'imageFilesInUse' | 'getMeta' | 'setMeta'>;

/**
 * Moves picture files between the phone and storage. Cards sync first and only carry a file name, so a
 * slow or failing picture never holds up words or reviews. Run it after a word sync that succeeded.
 */
export class PictureSync {
  private running: Promise<boolean> | null = null;

  constructor(
    private readonly store: PictureStore,
    private readonly files: PictureFiles,
    private readonly remote: PictureRemote,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Resolves true if a picture arrived on the phone; concurrent callers share the run. */
  sync(): Promise<boolean> {
    this.running ??= this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run(): Promise<boolean> {
    const uploads = await this.upload();
    const downloads = await this.download();
    if (uploads.failed + downloads.failed === 0) await this.cleanUp();
    return downloads.done > 0;
  }

  private async upload(): Promise<TransferCount> {
    const inUse = new Set(await this.store.imageFilesInUse());
    return transferEach(await this.store.pendingUploads(), async (file) => {
      if (inUse.has(file)) await this.remote.upload(file, await this.files.read(file));
      await this.store.clearUpload(file);
    });
  }

  private async download(): Promise<TransferCount> {
    const here = new Set((await this.files.list()).map((p) => p.file));
    const missing = (await this.store.imageFilesInUse()).filter((file) => !here.has(file));
    return transferEach(missing, async (file) => this.files.download(await this.remote.signedUrl(file), file));
  }

  /**
   * Once a day, deletes files no card uses: replaced pictures, deleted words, half-finished saves. A file
   * younger than a day stays, because its card may still be on the way. Deleting can't be undone, so the
   * server's cards count as well as this phone's, which can be behind.
   */
  private async cleanUp(): Promise<void> {
    const now = this.now().getTime();
    const last = await this.store.getMeta(LAST_CLEANUP_KEY);
    if (last && now - new Date(last).getTime() < DAY_MS) return;

    // Listed before asking which are in use, so a picture saved in between is never mistaken for an unused one.
    const [remote, local] = [await this.remote.list(), await this.files.list()];
    const inUse = new Set([...await this.remote.inUse(), ...await this.store.imageFilesInUse()]);
    const unused = (pictures: StoredPicture[]): string[] =>
      pictures.filter((p) => !inUse.has(p.file) && now - p.savedAt.getTime() > DAY_MS).map((p) => p.file);

    const goneRemotely = unused(remote);
    if (goneRemotely.length > 0) await this.remote.delete(goneRemotely);
    for (const file of unused(local)) await this.files.delete(file);
    await this.store.setMeta(LAST_CLEANUP_KEY, this.now().toISOString());
  }
}

interface TransferCount { done: number; failed: number }

/** One at a time, to go easy on a phone connection. A failure is left for the next sync and doesn't stop the rest. */
async function transferEach(files: string[], transfer: (file: string) => Promise<void>): Promise<TransferCount> {
  const count: TransferCount = { done: 0, failed: 0 };
  for (const file of files) {
    try {
      await transfer(file);
      count.done++;
    } catch (e) {
      count.failed++;
      console.log('picture skipped', file, e);
    }
  }
  return count;
}
