import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { MAX_IMAGE_BYTES } from '@kilma/core';
import { downloadImage } from './image_download.ts';
import { KilmaError } from './errors.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const LINK = 'https://pics.example.com/camel';

/** A web that answers from a table and remembers what was asked. */
function web(pages: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetchFn = ((input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    return Promise.resolve(pages[url]?.() ?? new Response('not found', { status: 404 }));
  }) as typeof fetch;
  return { asked, fetchFn };
}
const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });

Deno.test('accepts each picture type by its content, whatever the site calls it', async () => {
  const text = (s: string) => new TextEncoder().encode(s);
  const samples: [Uint8Array<ArrayBuffer>, string, string][] = [
    [PNG, 'image/png', 'png'],
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg', 'jpg'],
    [text('GIF89a....'), 'image/gif', 'gif'],
    [text('RIFF....WEBPVP8 '), 'image/webp', 'webp'],
  ];
  for (const [bytes, mimeType, extension] of samples) {
    const { fetchFn } = web({ [LINK]: () => new Response(bytes, { headers: { 'content-type': 'text/plain' } }) });
    const image = await downloadImage(LINK, fetchFn);
    assertEquals([image.mimeType, image.extension, image.bytes], [mimeType, extension, bytes]);
  }
});

Deno.test('rejects a web page that claims to be an image', async () => {
  const { fetchFn } = web({ [LINK]: () => new Response('<!doctype html>', { headers: { 'content-type': 'image/png' } }) });
  await assertRejects(() => downloadImage(LINK, fetchFn), KilmaError, 'isn’t a JPEG, PNG, WebP or GIF');
});

Deno.test('rejects addresses that are not public https, without asking them', async () => {
  const { asked, fetchFn } = web({});
  for (const url of [
    'http://pics.example.com/a.png', 'https://localhost/a.png', 'https://localhost./a.png', 'https://127.0.0.1/a.png',
    'https://10.0.0.1/a.png', 'https://2130706433/a.png', 'https://169.254.169.254/latest', 'https://[::1]/a.png',
    'https://db.internal/a.png', 'https://kong/a.png', 'not a link',
  ]) {
    await assertRejects(() => downloadImage(url, fetchFn), KilmaError);
  }
  assertEquals(asked, []);
});

Deno.test('follows up to three redirects', async () => {
  const at = (n: number) => `https://pics.example.com/${n}`;
  const { fetchFn } = web({ [at(0)]: redirect('/1'), [at(1)]: redirect(at(2)), [at(2)]: redirect(at(3)), [at(3)]: () => new Response(PNG) });
  assertEquals((await downloadImage(at(0), fetchFn)).extension, 'png');
});

Deno.test('rejects a fourth redirect', async () => {
  const { asked, fetchFn } = web({ [LINK]: redirect(LINK) });
  await assertRejects(() => downloadImage(LINK, fetchFn), KilmaError);
  assertEquals(asked.length, 4);
});

Deno.test('rejects a redirect to a private address', async () => {
  const { asked, fetchFn } = web({ [LINK]: redirect('https://127.0.0.1/') });
  await assertRejects(() => downloadImage(LINK, fetchFn), KilmaError);
  assertEquals(asked, [LINK]);
});

Deno.test('stops reading a picture over the size limit, even with no declared size', async () => {
  let sent = 0;
  const endless = () => new Response(new ReadableStream({
    pull(c) { sent += 1024 * 1024; c.enqueue(new Uint8Array(1024 * 1024)); },
  }));
  const { fetchFn } = web({ [LINK]: endless });
  await assertRejects(() => downloadImage(LINK, fetchFn), KilmaError, '5 MB');
  assertEquals(sent < MAX_IMAGE_BYTES * 2, true);
});

Deno.test('a missing page or a site that times out gives a readable error', async () => {
  await assertRejects(() => downloadImage(LINK, web({}).fetchFn), KilmaError, '404');
  const slow = (() => Promise.reject(new DOMException('timed out', 'TimeoutError'))) as typeof fetch;
  await assertRejects(() => downloadImage(LINK, slow), KilmaError);
});
