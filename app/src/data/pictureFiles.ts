import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchImageLibraryAsync } from 'expo-image-picker';
import type { PictureFiles } from '../sync/pictureSync';

/** Plenty for a picture on a phone-wide card, and small enough to sync quickly. */
const MAX_SIDE = 1200;
const JPEG_QUALITY = 0.8;

/** Cards store file names only: the document folder's own path can change when the app updates. */
const folder = new Directory(Paths.document, 'card-pictures');
const ensureFolder = (): void => folder.create({ intermediates: true, idempotent: true });

/** Where a word's picture is on this phone, or null if it has none or it hasn't been downloaded yet. */
export function pictureUri(file: string): string | null {
  if (!file) return null;
  const saved = new File(folder, file);
  return saved.exists ? saved.uri : null;
}

/** Asks for a photo and returns a shrunk JPEG in the cache folder, or null if the person cancels. */
export async function pickPicture(): Promise<string | null> {
  const picked = await launchImageLibraryAsync({ mediaTypes: ['images'] });
  const photo = picked.assets?.[0];
  if (!photo) return null;
  const image = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > MAX_SIDE) {
    image.resize(photo.width >= photo.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const saved = await (await image.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
  return saved.uri;
}

/**
 * Copies a picked picture into the pictures folder. Returns the file name to store on the card. A copy, so the
 * form can still show it and try again if saving the word fails; the system clears the cache folder itself.
 */
export async function keepPicture(cacheUri: string): Promise<string> {
  ensureFolder();
  const name = `${randomUUID()}.jpg`;
  await new File(cacheUri).copy(new File(folder, name));
  return name;
}

/** Removes every picture from the phone, on sign-out. */
export function deleteAllPictures(): void {
  if (folder.exists) folder.delete();
}

export const pictureFiles: PictureFiles = {
  list: async () => {
    ensureFolder();
    return folder.list()
      .filter((entry): entry is File => entry instanceof File)
      // An unknown date counts as new, so cleanup leaves the file alone.
      .map((f) => ({ file: f.name, savedAt: new Date(f.info().modificationTime ?? Date.now()) }));
  },
  read: (file) => new File(folder, file).arrayBuffer(),
  download: async (url, file) => {
    ensureFolder();
    // Android can leave a partial file when a download breaks off, so it only gets its real name once complete.
    const partial = new File(Paths.cache, `${file}.part`);
    if (partial.exists) partial.delete();
    await File.downloadFileAsync(url, partial);
    await partial.move(new File(folder, file));
  },
  delete: async (file) => { new File(folder, file).delete(); },
};
