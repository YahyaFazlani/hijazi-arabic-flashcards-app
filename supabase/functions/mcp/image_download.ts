import { MAX_IMAGE_BYTES } from '@kilma/core';
import { KilmaError } from './errors.ts';

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

export interface DownloadedImage {
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
  extension: 'jpg' | 'png' | 'webp' | 'gif';
}

/**
 * Fetches a picture from a link the user or ChatGPT chose. The link is untrusted: this runs next to the
 * database, so it only talks to public https names, checks every redirect, and reads at most the size limit.
 */
export async function downloadImage(url: string, fetchFn: typeof fetch = fetch): Promise<DownloadedImage> {
  // One deadline for the whole download, redirects and body included.
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const bytes = await readLimited(await followRedirects(url, fetchFn, signal));
    const type = imageType(bytes);
    if (!type) throw new KilmaError('That link isn’t a JPEG, PNG, WebP or GIF picture. Use a direct link to the image file.');
    return { bytes, ...type };
  } catch (e) {
    if (e instanceof KilmaError) throw e;
    throw new KilmaError('Couldn’t download that picture: the site didn’t respond in time or refused. Try another link.');
  }
}

async function followRedirects(url: string, fetchFn: typeof fetch, signal: AbortSignal): Promise<Response> {
  let target = publicUrl(url);
  for (let redirects = 0; ; redirects++) {
    const response = await fetchFn(target.href, { redirect: 'manual', signal });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      if (redirects === MAX_REDIRECTS) throw new KilmaError('That picture link redirects too many times. Use a direct link.');
      target = publicUrl(location, target);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new KilmaError(`Couldn’t download that picture: the site answered ${response.status}.`);
    }
    return response;
  }
}

/** Only https on a public host name. Every IP address is refused, so no private range can slip through in an odd notation. */
function publicUrl(url: string, base?: URL): URL {
  const parsed = URL.parse(url, base);
  if (parsed?.protocol !== 'https:') throw new KilmaError('The picture link has to start with https://.');
  const host = parsed.hostname.replace(/\.$/, '');
  const isIp = host.startsWith('[') || /^[\d.]+$/.test(host);
  const isLocalName = !host.includes('.') || /\.(localhost|local|internal)$/.test(host);
  if (isIp || isLocalName) throw new KilmaError('That picture link isn’t on a public website.');
  return parsed;
}

async function readLimited(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the download.
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_IMAGE_BYTES) throw new KilmaError('That picture is over 5 MB. Use a smaller one.');
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Reads the type from the file's first bytes; sites often mislabel files. */
function imageType(bytes: Uint8Array): Pick<DownloadedImage, 'mimeType' | 'extension'> | null {
  const text = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return { mimeType: 'image/png', extension: 'png' };
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return { mimeType: 'image/webp', extension: 'webp' };
  if (/^GIF8[79]a$/.test(text(0, 6))) return { mimeType: 'image/gif', extension: 'gif' };
  return null;
}
