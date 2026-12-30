// Minimal ZIP/CBZ reader. Pages are read from disk one at a time, so a
// 300 MB volume opens instantly.
const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const view = async blob => new DataView(await blob.arrayBuffer());

export const isImage = name => IMAGE.test(name);
export const sortPages = list => list.sort(byName);

export async function listPages(file) {
  const tail = await view(file.slice(Math.max(0, file.size - 65557)));
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This file is not a ZIP or CBZ archive.');
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (start === 0xffffffff) throw new Error('Archives over 4 GB are not supported.');

  const dir = await view(file.slice(start, start + size));
  const pages = [];
  for (let i = 0, p = 0; i < count && p + 46 <= dir.byteLength; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = dir.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    if (isImage(name) && !name.startsWith('__MACOSX')) {
      if (dir.getUint16(p + 8, true) & 1) throw new Error('This archive is password protected.');
      pages.push({
        name,
        method: dir.getUint16(p + 10, true),
        size: dir.getUint32(p + 20, true),
        offset: dir.getUint32(p + 42, true),
      });
    }
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  if (!pages.length) throw new Error('No image pages were found in this archive.');
  return sortPages(pages);
}

export async function readPage(file, page) {
  const head = await view(file.slice(page.offset, page.offset + 30));
  const start = page.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = file.slice(start, start + page.size);
  const type = MIME[page.name.split('.').pop().toLowerCase()];
  if (page.method === 0) return new Blob([raw], { type });
  if (page.method !== 8) throw new Error('This archive uses an unsupported compression type.');
  const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  return new Blob([out], { type });
}
