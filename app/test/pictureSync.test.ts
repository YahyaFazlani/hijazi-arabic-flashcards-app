import { beforeEach, describe, expect, it } from 'vitest';
import { PictureSync, type PictureFiles, type PictureRemote, type PictureStore, type StoredPicture } from '../src/sync/pictureSync';

const NOW = new Date('2026-12-22T12:00:00Z');
const hoursAgo = (h: number): Date => new Date(NOW.getTime() - h * 3_600_000);

/** The words' side: which pictures cards use, and which wait to upload. */
class FakeStore implements PictureStore {
  inUse: string[] = [];
  waiting: string[] = [];
  private meta = new Map<string, string>();
  pendingUploads = async () => [...this.waiting];
  clearUpload = async (file: string) => { this.waiting = this.waiting.filter((f) => f !== file); };
  imageFilesInUse = async () => [...this.inUse];
  getMeta = async (key: string) => this.meta.get(key) ?? null;
  setMeta = async (key: string, value: string) => { this.meta.set(key, value); };
}

/** A folder of dated files; `broken` ones fail when touched. Stands in for both the phone and the bucket. */
class Folder {
  saved = new Map<string, Date>();
  broken = new Set<string>();
  put(file: string, savedAt: Date = NOW): this { this.saved.set(file, savedAt); return this; }
  names = (): string[] => [...this.saved.keys()].sort();
  list = async (): Promise<StoredPicture[]> => [...this.saved].map(([file, savedAt]) => ({ file, savedAt }));
  protected touch(file: string): void { if (this.broken.has(file)) throw new Error(`${file} failed`); }
}
class FakePhone extends Folder implements PictureFiles {
  read = async (file: string) => { this.touch(file); return new ArrayBuffer(1); };
  download = async (_url: string, file: string) => { this.touch(file); this.put(file); };
  delete = async (file: string) => { this.saved.delete(file); };
}
class FakeBucket extends Folder implements PictureRemote {
  /** Pictures the server's cards use, or null when it can't be asked. */
  cardsUse: string[] | null = [];
  inUse = async () => {
    if (!this.cardsUse) throw new Error('offline');
    return this.cardsUse;
  };
  upload = async (file: string) => { this.touch(file); this.put(file); };
  signedUrl = async (file: string) => {
    if (!this.saved.has(file)) throw new Error('missing');
    return `https://storage/${file}`;
  };
  delete = async (files: string[]) => { files.forEach((f) => this.saved.delete(f)); };
}

let store: FakeStore;
let phone: FakePhone;
let bucket: FakeBucket;
let now: Date;
let pictures: PictureSync;

beforeEach(() => {
  store = new FakeStore();
  phone = new FakePhone();
  bucket = new FakeBucket();
  now = NOW;
  pictures = new PictureSync(store, phone, bucket, () => now);
});

describe('uploading', () => {
  it('sends waiting pictures and stops tracking them', async () => {
    store.inUse = store.waiting = ['a.jpg'];
    phone.put('a.jpg');
    expect(await pictures.sync()).toBe(false);
    expect(bucket.names()).toEqual(['a.jpg']);
    expect(store.waiting).toEqual([]);
  });

  it('keeps a failed one waiting and still sends the others', async () => {
    store.inUse = store.waiting = ['a.jpg', 'b.jpg'];
    phone.put('a.jpg').put('b.jpg');
    bucket.broken.add('a.jpg');
    await pictures.sync();
    expect(store.waiting).toEqual(['a.jpg']);
    expect(bucket.names()).toEqual(['b.jpg']);
  });

  it('drops a waiting picture no word uses any more', async () => {
    store.waiting = ['old.jpg'];
    phone.put('old.jpg');
    await pictures.sync();
    expect(store.waiting).toEqual([]);
    expect(bucket.names()).toEqual([]);
  });
});

describe('downloading', () => {
  it('fetches pictures the phone is missing and says something arrived', async () => {
    store.inUse = ['a.png'];
    bucket.put('a.png');
    expect(await pictures.sync()).toBe(true);
    expect(phone.names()).toEqual(['a.png']);
    expect(await pictures.sync()).toBe(false);
  });

  it('carries on after one fails', async () => {
    store.inUse = ['gone.png', 'b.png'];
    bucket.put('b.png');
    expect(await pictures.sync()).toBe(true);
    expect(phone.names()).toEqual(['b.png']);
  });
});

describe('cleaning up', () => {
  it('deletes unused pictures over a day old on both sides, and keeps used and recent ones', async () => {
    store.inUse = ['used.jpg'];
    for (const side of [phone, bucket]) side.put('used.jpg', hoursAgo(100)).put('old.jpg', hoursAgo(25)).put('recent.jpg', hoursAgo(23));
    await pictures.sync();
    expect(phone.names()).toEqual(['recent.jpg', 'used.jpg']);
    expect(bucket.names()).toEqual(['recent.jpg', 'used.jpg']);
  });

  it('keeps a picture the server still uses, even if this phone doesn’t know the word', async () => {
    bucket.cardsUse = ['theirs.png'];
    bucket.put('theirs.png', hoursAgo(100));
    await pictures.sync();
    expect(bucket.names()).toEqual(['theirs.png']);
  });

  it('deletes nothing when the server can’t say what is in use', async () => {
    bucket.cardsUse = null;
    for (const side of [phone, bucket]) side.put('old.jpg', hoursAgo(48));
    await expect(pictures.sync()).rejects.toThrow('offline');
    expect([phone.names(), bucket.names()]).toEqual([['old.jpg'], ['old.jpg']]);
  });

  it('runs at most once a day', async () => {
    await pictures.sync();
    bucket.put('old.jpg', hoursAgo(48));
    await pictures.sync();
    expect(bucket.names()).toEqual(['old.jpg']);
    now = new Date(NOW.getTime() + 25 * 3_600_000);
    await pictures.sync();
    expect(bucket.names()).toEqual([]);
  });

  it('waits while a transfer is failing', async () => {
    store.inUse = ['gone.png'];
    bucket.put('old.jpg', hoursAgo(48));
    await pictures.sync();
    expect(bucket.names()).toEqual(['old.jpg']);
  });
});

it('shares one run between callers', async () => {
  store.inUse = ['a.png'];
  bucket.put('a.png');
  expect(await Promise.all([pictures.sync(), pictures.sync()])).toEqual([true, true]);
});
