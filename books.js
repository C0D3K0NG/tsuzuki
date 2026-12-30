// The user's own manga files, kept in this browser's IndexedDB.
import { readPage, sortPages } from './zip.js';

const db = new Promise((ok, fail) => {
  const req = indexedDB.open('tsuzuki', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('books', { keyPath: 'id' });
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});

async function run(mode, fn) {
  const tx = (await db).transaction('books', mode);
  const req = fn(tx.objectStore('books'));
  return new Promise((ok, fail) => {
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => fail(tx.error || new Error('Could not save the file.'));
  });
}

export const allBooks = () => run('readonly', s => s.getAll());
export const removeBook = id => run('readwrite', s => s.delete(id));
export const pageBlob = (book, i) => book.pages[i].blob ?? readPage(book.file, book.pages[i]);

export async function addBook(title, { file, pages }) {
  const book = { id: crypto.randomUUID(), title, file, pages: sortPages(pages), added: Date.now() };
  book.cover = await shrink(await pageBlob(book, 0));
  await run('readwrite', s => s.put(book));
}

async function shrink(blob) {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(184, Math.max(1, Math.round(184 * bmp.height / bmp.width)));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}
