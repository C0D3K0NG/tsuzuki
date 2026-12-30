import { pageBlob } from './books.js';

const $ = id => document.getElementById(id);
const stage = $('r-stage');
let s = null; // open reading session

export async function openReader(book, onClose) {
  const key = `mark:${book.id}`;
  const saved = (await chrome.storage.local.get(key))[key];
  s = { book, key, onClose, page: 0, rtl: true, scroll: false, ...saved, urls: new Map(), back: document.activeElement };
  s.page = Math.min(s.page, book.pages.length - 1);
  $('r-title').textContent = book.title;
  $('r-range').max = book.pages.length;
  $('reader').hidden = false;
  document.body.style.overflow = 'hidden';
  $('reader').focus();
  layout();
}

function close() {
  save();
  s.observer?.disconnect();
  const { urls, onClose, back } = s;
  s = null;
  stage.replaceChildren();
  urls.forEach(p => p.then(URL.revokeObjectURL, () => {}));
  $('reader').hidden = true;
  document.body.style.overflow = '';
  back?.focus?.();
  onClose();
}

const save = () => chrome.storage.local.set({ [s.key]: { page: s.page, rtl: s.rtl, scroll: s.scroll } });

function pageUrl(i) {
  if (!s.urls.has(i)) s.urls.set(i, Promise.resolve(pageBlob(s.book, i)).then(URL.createObjectURL));
  return s.urls.get(i);
}
// Keep only nearby pages in memory.
function trim(keep) {
  for (const [i, p] of s.urls) {
    if (Math.abs(i - s.page) > keep) { p.then(URL.revokeObjectURL, () => {}); s.urls.delete(i); }
  }
}

function labels() {
  $('r-count').textContent = `${s.page + 1} / ${s.book.pages.length}`;
  $('r-range').value = s.page + 1;
  $('r-range').dir = s.rtl && !s.scroll ? 'rtl' : 'ltr';
  $('r-mode').textContent = s.scroll ? 'Switch to pages' : 'Switch to scrolling';
  $('r-dir').textContent = s.rtl ? 'Right to left' : 'Left to right';
  $('r-dir').hidden = s.scroll;
}

function layout() {
  s.observer?.disconnect();
  stage.className = s.scroll ? 'scroll' : 'paged';
  stage.replaceChildren();
  if (!s.scroll) return show(s.page);

  const boxes = s.book.pages.map((_, i) => {
    const box = document.createElement('div');
    box.className = 'page';
    box.dataset.i = i;
    return box;
  });
  stage.append(...boxes);
  boxes[s.page].scrollIntoView();
  const session = s;
  s.observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || target.dataset.asked) continue;
      target.dataset.asked = '1';
      fill(target, session);
    }
  }, { root: stage, rootMargin: '1200px 0px' });
  boxes.forEach(b => s.observer.observe(b));
  labels();
}

// Swap a placeholder for its image. If it sits above the viewport, shift the
// scroll position by the height change so the page being read stays put.
async function fill(box, session) {
  const i = +box.dataset.i;
  let node;
  try {
    node = Object.assign(new Image(), { src: await pageUrl(i), alt: `Page ${i + 1}` });
    await node.decode();
  } catch { node = document.createTextNode('This page could not be opened.'); }
  if (s !== session || !box.isConnected) return;
  const above = box.getBoundingClientRect().top < stage.getBoundingClientRect().top - 1;
  const before = box.offsetHeight;
  box.append(node);
  box.classList.add('ready');
  if (above) stage.scrollTop += box.offsetHeight - before;
}

async function show(i) {
  if (i < 0 || i >= s.book.pages.length) return;
  s.page = i;
  labels(); save();
  const session = s;
  if (s.scroll) return stage.children[i].scrollIntoView();
  let node;
  try {
    const url = await pageUrl(i);
    node = Object.assign(new Image(), { src: url, alt: `Page ${i + 1}`, draggable: false });
    await node.decode();
  } catch { node = document.createTextNode('This page could not be opened.'); }
  if (s !== session || s.page !== i || s.scroll) return;
  stage.replaceChildren(node);
  stage.scrollTop = 0;
  trim(3);
  if (i + 1 < s.book.pages.length) pageUrl(i + 1).catch(() => {});
}

let scrollTimer;
stage.onscroll = () => {
  if (!s?.scroll) return;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    if (!s?.scroll) return;
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    const i = [...stage.children].findIndex(b => b.getBoundingClientRect().bottom > middle);
    if (i >= 0 && i !== s.page) { s.page = i; labels(); save(); }
  }, 120);
};
stage.onclick = e => {
  if (s.scroll) return;
  const box = stage.getBoundingClientRect();
  const left = e.clientX < box.left + box.width / 2;
  show(s.page + (left === s.rtl ? 1 : -1));
};
$('r-range').oninput = e => show(+e.target.value - 1);
$('r-close').onclick = close;
$('r-mode').onclick = () => { s.scroll = !s.scroll; save(); layout(); };
$('r-dir').onclick = () => { s.rtl = !s.rtl; save(); labels(); };
addEventListener('keydown', e => {
  if (!s) return;
  if (e.key === 'Escape') return close();
  if (s.scroll || e.target === $('r-range')) return;
  const step = { ArrowLeft: s.rtl ? 1 : -1, ArrowRight: s.rtl ? -1 : 1, PageDown: 1, PageUp: -1 }[e.key];
  if (step) { e.preventDefault(); show(s.page + step); }
});
