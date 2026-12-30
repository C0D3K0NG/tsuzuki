import { pageBlob } from './books.js';
import { animate, still } from './motion.js';

const $ = id => document.getElementById(id);
const stage = $('r-stage');
const root = $('reader');
const DEFAULTS = { layout: 'single', rtl: true, fit: 'page', bg: 'black', bright: 100, warm: 0, strip: 60 };
let s = null; // the open reading session

/* ---------- open, close, save ---------- */
export async function openReader(book, { onClose, next } = {}) {
  const key = `mark:${book.id}`;
  const got = await chrome.storage.local.get([key, 'prefs']);
  const old = got[key] || {};
  // The reader grows out of the cover or button that opened it.
  const from = !s && document.activeElement?.getBoundingClientRect();
  if (s) end();
  s = {
    book, key, onClose, next, back: document.activeElement,
    page: Math.min(old.done ? 0 : old.page || 0, book.pages.length - 1),
    shown: 1, zoom: 1, turn: 0, cache: new Map(), marks: new Set(old.marks),
    // Direction and layout belong to a book; colours carry over between books.
    prefs: { ...DEFAULTS, ...got.prefs, ...book.defaults, ...old.prefs, ...(old.scroll && { layout: 'scroll' }) },
  };
  $('r-title').textContent = book.title;
  $('r-range').max = book.pages.length;
  root.hidden = false;
  root.classList.remove('bare');
  panel(null);
  document.body.style.overflow = 'hidden';
  root.focus();
  if (from) {
    root.style.transformOrigin = `${from.left + from.width / 2}px ${from.top + from.height / 2}px`;
    animate(root, [{ opacity: 0, transform: 'scale(.82)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  applyPrefs();
  layout();
}

function end() {
  loaded();
  autoScroll(false);
  s.observer?.disconnect();
  gridObserver?.disconnect();
  for (const p of s.cache.values()) p.then(drop, () => {});
  for (const b of stage.children) if (b.dataset.url) URL.revokeObjectURL(b.dataset.url);
  stage.replaceChildren();
  $('r-pages').replaceChildren();
  thumbs.splice(0).forEach(URL.revokeObjectURL);
  s = null;
}
async function close() {
  if (s.closing) return;
  s.closing = true;
  const { onClose, back } = s;
  await save();
  await animate(root, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 150, easing: 'ease-in' });
  end();
  if (document.fullscreenElement) document.exitFullscreen();
  root.hidden = true;
  document.body.style.overflow = '';
  back?.focus?.();
  onClose?.();
}
function save() {
  const { layout, rtl, fit, strip, ...look } = s.prefs;
  return chrome.storage.local.set({
    [s.key]: {
      page: s.page, total: s.book.pages.length, title: s.book.title, updated: Date.now(),
      done: s.page + s.shown >= s.book.pages.length, marks: [...s.marks], prefs: { layout, rtl, fit, strip },
    },
    prefs: look,
  });
}

/* ---------- images ---------- */
const drop = ({ url, own }) => own && URL.revokeObjectURL(url);

async function source(i) {
  const page = s.book.pages[i];
  if (page.url) return { url: page.url };
  return { url: URL.createObjectURL(await pageBlob(s.book, i)), own: true };
}
async function picture(i, retry = Boolean(s.book.pages[i].url)) {
  const session = s;
  const src = await source(i);
  const img = Object.assign(new Image(), { src: src.url, alt: `Page ${i + 1}`, draggable: false });
  try { await img.decode(); } catch (e) {
    // Online pages get one more try after a dropped connection.
    if (!retry) throw e;
    await new Promise(r => setTimeout(r, 600));
    if (s !== session) throw e;
    return picture(i, false);
  }
  return { ...src, img };
}
function cached(i) {
  if (!s.cache.has(i)) s.cache.set(i, picture(i));
  return s.cache.get(i);
}
const wide = i => cached(i).then(({ img }) => img.naturalWidth > img.naturalHeight, () => false);

/* ---------- labels and preferences ---------- */
function labels() {
  const n = s.book.pages.length;
  const last = Math.min(n, s.page + s.shown);
  $('r-count').textContent = `${s.page + 1}${last > s.page + 1 ? `-${last}` : ''} / ${n}`;
  $('r-range').value = s.page + 1;
  $('r-range').dir = s.prefs.rtl && s.prefs.layout !== 'scroll' ? 'rtl' : 'ltr';
  $('r-mark').textContent = s.marks.has(s.page) ? 'Bookmarked' : 'Bookmark';
  $('r-mark').setAttribute('aria-pressed', s.marks.has(s.page));
}
function applyPrefs() {
  const p = s.prefs;
  root.dataset.bg = p.bg;
  root.style.setProperty('--bright', p.bright / 100);
  root.style.setProperty('--warm', p.warm / 100);
  root.style.setProperty('--strip', `${p.strip}%`);
  for (const el of $('r-settings').elements) {
    if (el.name) el.value = el.name === 'rtl' ? String(p.rtl) : p[el.name];
  }
  $('r-auto').hidden = p.layout !== 'scroll';
  for (const el of root.querySelectorAll('[data-for]')) el.hidden = (el.dataset.for === 'scroll') !== (p.layout === 'scroll');
}
$('r-settings').oninput = e => {
  const { name, value, type } = e.target;
  s.prefs[name] = name === 'rtl' ? value === 'true' : type === 'range' ? +value : value;
  applyPrefs();
  if (['layout', 'rtl', 'fit'].includes(name)) layout();
  save();
};

/* ---------- layout ---------- */
function layout() {
  loaded();
  autoScroll(false);
  s.observer?.disconnect();
  for (const b of stage.children) if (b.dataset.url) URL.revokeObjectURL(b.dataset.url);
  stage.replaceChildren();
  s.zoom = 1; s.shown = 1;
  stage.className = s.prefs.layout === 'scroll' ? 'scroll' : 'paged';
  if (s.prefs.layout === 'scroll') strip(); else show(s.page);
}

let slow; // timer for the loading message
async function show(i) {
  if (!s) return;
  const n = s.book.pages.length;
  if (i < 0) return;
  if (i >= n) return finish();
  const step = Math.sign(i - s.page);
  s.page = i;
  if (s.prefs.layout === 'scroll') {
    labels(); save();
    return stage.children[i].scrollIntoView();
  }
  const session = s, turn = ++s.turn;
  const gone = () => s !== session || s.turn !== turn;
  labels();
  clearTimeout(slow);
  slow = setTimeout(() => !gone() && root.classList.add('loading'), 250);
  const group = [i];
  // Covers and wide pages stand alone; other pages pair up.
  if (s.prefs.layout === 'double' && i > 0 && i + 1 < n && !await wide(i)) {
    if (gone()) return;
    if (!await wide(i + 1)) group.push(i + 1);
  }
  if (gone()) return;
  const nodes = await Promise.all(group.map(async p => {
    try { return (await cached(p)).img; } catch { return broken(p); }
  }));
  if (gone()) return;
  loaded();
  s.shown = group.length;
  const sheet = document.createElement('div');
  sheet.className = `sheet fit-${s.prefs.fit}${group.length > 1 ? ' two' : ''}${s.prefs.rtl ? ' rtl' : ''}`;
  sheet.append(...nodes);
  stage.replaceChildren(sheet);
  if (step) {
    // The new page arrives from the side you are reading towards.
    const side = step * (s.prefs.rtl ? -1 : 1);
    animate(sheet, [{ opacity: 0.2, transform: `translateX(${side * 56}px)` }, { opacity: 1, transform: 'none' }], { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  setZoom(s.zoom);
  stage.scrollTop = 0;
  stage.scrollLeft = s.prefs.rtl ? stage.scrollWidth : 0;
  labels(); save();
  for (const [k, p] of s.cache) if (Math.abs(k - i) > 4) { p.then(drop, () => {}); s.cache.delete(k); }
  for (let k = i + s.shown; k < Math.min(n, i + s.shown + 2); k++) cached(k).catch(() => {});
}
const loaded = () => { clearTimeout(slow); root.classList.remove('loading'); };
function broken(i) {
  const box = Object.assign(document.createElement('div'), { className: 'broken', textContent: `Page ${i + 1} could not be opened. ` });
  const retry = Object.assign(document.createElement('button'), { textContent: 'Try again' });
  retry.onclick = e => { e.stopPropagation(); s.cache.delete(i); layout(); };
  box.append(retry);
  return box;
}
const forward = () => stage.querySelector('.done') ? undefined : show(s.page + s.shown);
async function backward() {
  if (stage.querySelector('.done')) return show(s.page);
  let to = s.page - 1;
  if (s.prefs.layout === 'double' && to > 1) {
    const session = s, from = s.page;
    if (!await wide(to) && !await wide(to - 1)) to--;
    if (s !== session || s.page !== from) return;
  }
  show(to);
}

function endCard() {
  const box = Object.assign(document.createElement('div'), { className: 'done' });
  const btn = (text, fn, cls = '') => Object.assign(document.createElement('button'), { textContent: text, className: cls, onclick: e => { e.stopPropagation(); fn(); } });
  box.append(Object.assign(document.createElement('div'), { className: 'seal', textContent: '完', lang: 'ja', ariaHidden: 'true' }),
    Object.assign(document.createElement('h2'), { textContent: 'You reached the end' }));
  if (s.next) {
    const { title, open } = s.next;
    box.append(Object.assign(document.createElement('p'), { textContent: `Up next: ${title}` }),
      btn('Read next', async () => { await save(); open(); }, 'main'));
  }
  box.append(btn('Back to library', close), btn('Start again', () => show(0)));
  return box;
}
function finish() { s.turn++; loaded(); save(); stage.replaceChildren(endCard()); }

/* ---------- scrolling layout ---------- */
function strip() {
  const boxes = s.book.pages.map((_, i) => {
    const box = Object.assign(document.createElement('div'), { className: 'page' });
    box.dataset.i = i;
    return box;
  });
  stage.append(...boxes, endCard());
  boxes[s.page].scrollIntoView();
  const session = s;
  s.observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) isIntersecting ? fill(target, session) : empty(target);
  }, { root: stage, rootMargin: '1500px 0px' });
  boxes.forEach(b => s.observer.observe(b));
  labels();
}
// Swap a placeholder for its image. If it sits above the viewport, shift the
// scroll position by the height change so the page being read stays put.
async function fill(box, session) {
  if (box.dataset.asked) return;
  const ask = box.dataset.asked = String(Math.random());
  const i = +box.dataset.i;
  let node, pic;
  try { pic = await picture(i); node = pic.img; } catch { node = broken(i); }
  if (s !== session || !box.isConnected || box.dataset.asked !== ask) return pic && drop(pic);
  const above = box.getBoundingClientRect().top < stage.getBoundingClientRect().top - 1;
  const before = box.offsetHeight;
  if (pic?.own) box.dataset.url = pic.url;
  box.style.height = '';
  box.replaceChildren(node);
  box.classList.add('ready');
  if (above) stage.scrollTop += box.offsetHeight - before;
}
// Free pages far from view, keeping their height, so long books stay light.
function empty(box) {
  delete box.dataset.asked;
  if (!box.firstChild) return;
  box.style.height = `${box.offsetHeight}px`;
  box.replaceChildren();
  if (box.dataset.url) { URL.revokeObjectURL(box.dataset.url); delete box.dataset.url; }
}
let scrollTimer;
stage.onscroll = () => {
  if (s?.prefs.layout !== 'scroll') return;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    if (s?.prefs.layout !== 'scroll') return;
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    const boxes = [...stage.querySelectorAll('.page')];
    let i = boxes.findIndex(b => b.getBoundingClientRect().bottom > middle);
    if (i < 0) i = boxes.length - 1;
    if (i !== s.page) { s.page = i; labels(); save(); }
  }, 120);
};

// Page heights change with the window, so return to the page being read.
addEventListener('resize', () => {
  if (s?.prefs.layout !== 'scroll') return;
  for (const b of stage.querySelectorAll('.page')) b.style.height = '';
  stage.children[s.page].scrollIntoView();
});

let rolling = 0;
function autoScroll(on) {
  cancelAnimationFrame(rolling);
  rolling = 0;
  $('r-auto').textContent = on ? 'Stop scrolling' : 'Auto-scroll';
  if (!on) return;
  let at = stage.scrollTop, then = performance.now();
  const step = now => {
    // Follow jumps made by the reader itself, such as pages loading above.
    if (Math.abs(stage.scrollTop - at) > 2) at = stage.scrollTop;
    at += (now - then) * 0.09;
    then = now;
    stage.scrollTop = at;
    if (stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1) return autoScroll(false);
    rolling = requestAnimationFrame(step);
  };
  rolling = requestAnimationFrame(step);
}
$('r-auto').onclick = () => autoScroll(!rolling);

/* ---------- zoom, clicks, drag, swipe ---------- */
function setZoom(z) {
  s.zoom = Math.min(4, Math.max(1, z));
  const mid = stage.scrollWidth ? (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth : 0.5;
  const midY = stage.scrollHeight ? (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight : 0.5;
  stage.style.setProperty('--zoom', s.zoom);
  stage.scrollLeft = mid * stage.scrollWidth - stage.clientWidth / 2;
  stage.scrollTop = midY * stage.scrollHeight - stage.clientHeight / 2;
  stage.classList.toggle('zoomed', s.zoom > 1);
  $('r-zoom').textContent = `${Math.round(s.zoom * 100)}%`;
}
const zoomBy = f => s.prefs.layout !== 'scroll' && setZoom(s.zoom * f);
$('r-in').onclick = () => zoomBy(1.25);
$('r-out').onclick = () => zoomBy(0.8);
$('r-zoom').onclick = () => zoomBy(1 / s.zoom);
stage.addEventListener('wheel', e => {
  if (rolling) autoScroll(false);
  if (!e.ctrlKey || s.prefs.layout === 'scroll') return;
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
}, { passive: false });

let grab = null, dragged = false;
stage.onpointerdown = e => {
  dragged = false;
  grab = e.button === 0 && s.prefs.layout !== 'scroll' ? { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop, touch: e.pointerType === 'touch' } : null;
};
stage.onpointermove = e => {
  if (!grab) return;
  if (Math.hypot(e.clientX - grab.x, e.clientY - grab.y) > 6) dragged = true;
  // On touch the page follows the finger until it is let go.
  if (dragged && grab.touch && s.zoom === 1 && !still()) stage.firstElementChild.style.translate = `${e.clientX - grab.x}px`;
  if (dragged && !grab.touch) { stage.scrollLeft = grab.left - e.clientX + grab.x; stage.scrollTop = grab.top - e.clientY + grab.y; }
};
stage.onpointerup = e => {
  const dx = grab ? e.clientX - grab.x : 0;
  if (grab?.touch) letGo();
  if (grab?.touch && s.zoom === 1 && Math.abs(dx) > 50) turnTo(dx > 0 ? 'left' : 'right');
  grab = null;
};
stage.onpointercancel = () => { letGo(); grab = null; };
function letGo() {
  const sheet = stage.firstElementChild;
  const at = sheet?.style.translate;
  if (!at) return;
  sheet.style.translate = '';
  animate(sheet, [{ translate: at }, { translate: '0px' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
// "left" and "right" are sides of the screen; reading direction decides the rest.
const turnTo = side => (side === 'left') === s.prefs.rtl ? forward() : backward();
stage.onclick = e => {
  if (dragged || e.target.closest('button, .done')) return;
  if (rolling) return autoScroll(false);
  if (!$('r-settings').hidden) return panel(null);
  const box = stage.getBoundingClientRect();
  const at = (e.clientX - box.left) / box.width;
  if (s.prefs.layout === 'scroll' || (at > 0.35 && at < 0.65)) return bars();
  turnTo(at <= 0.35 ? 'left' : 'right');
};
const bars = () => { root.classList.toggle('bare'); panel(null); };

/* ---------- panels: settings and page grid ---------- */
function panel(name) {
  for (const id of ['r-settings', 'r-grid']) {
    $(id).hidden = id !== name;
    document.querySelector(`[aria-controls="${id}"]`).setAttribute('aria-expanded', id === name);
  }
  if (name) root.classList.remove('bare');
  if (name === 'r-grid') { autoScroll(false); drawGrid(); }
}
const toggle = id => panel($(id).hidden ? id : null);
for (const b of root.querySelectorAll('[aria-controls]')) b.onclick = () => toggle(b.getAttribute('aria-controls'));

let gridObserver;
const thumbs = [];
function drawGrid() {
  gridObserver?.disconnect();
  thumbs.splice(0).forEach(URL.revokeObjectURL);
  const only = $('r-only').checked;
  const session = s;
  const cells = s.book.pages.map((_, i) => {
    if (only && !s.marks.has(i)) return null;
    const b = Object.assign(document.createElement('button'), { className: `cell${s.marks.has(i) ? ' marked' : ''}` });
    b.dataset.i = i;
    b.setAttribute('aria-label', `Page ${i + 1}${s.marks.has(i) ? ', bookmarked' : ''}`);
    if (i === s.page) b.setAttribute('aria-current', 'true');
    b.append(Object.assign(document.createElement('span'), { textContent: i + 1 }));
    b.onclick = () => { panel(null); show(i); };
    return b;
  }).filter(Boolean);
  $('r-pages').replaceChildren(...(cells.length ? cells : ['No bookmarks yet. Press B on a page to add one.']));
  gridObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      gridObserver.unobserve(target);
      thumb(+target.dataset.i).then(url => {
        if (s === session && target.isConnected) target.prepend(Object.assign(new Image(), { src: url, alt: '' }));
      }).catch(() => {});
    }
  }, { root: $('r-pages'), rootMargin: '200px' });
  cells.forEach(c => gridObserver.observe(c));
  $('r-pages').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
}
async function thumb(i) {
  const page = s.book.pages[i];
  if (page.url) return page.url;
  const bmp = await createImageBitmap(await pageBlob(s.book, i), { resizeWidth: 160, resizeQuality: 'medium' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  const url = URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
  thumbs.push(url);
  return url;
}
$('r-only').onchange = drawGrid;

/* ---------- buttons and keys ---------- */
function mark() {
  s.marks.has(s.page) ? s.marks.delete(s.page) : s.marks.add(s.page);
  labels(); save();
  if (!$('r-grid').hidden) drawGrid();
}
const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => {});
$('r-close').onclick = close;
$('r-mark').onclick = mark;
$('r-full').onclick = fullscreen;
$('r-range').oninput = e => show(+e.target.value - 1);
document.addEventListener('fullscreenchange', () => { $('r-full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });

addEventListener('keydown', e => {
  if (!s || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') return $('r-settings').hidden && $('r-grid').hidden ? close() : panel(null);
  if (e.target.closest('select, input')) return;
  const scroll = s.prefs.layout === 'scroll';
  const onButton = e.target.closest('button');
  const keys = {
    b: mark, f: fullscreen, g: () => toggle('r-grid'), s: () => toggle('r-settings'), h: bars,
    d: () => { s.prefs.layout = s.prefs.layout === 'double' ? 'single' : 'double'; applyPrefs(); layout(); },
    a: () => scroll && autoScroll(!rolling),
    '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(0.8), 0: () => zoomBy(1 / s.zoom),
    Home: () => show(0), End: () => show(s.book.pages.length - 1),
    ...(!scroll && {
      ArrowLeft: () => turnTo('left'), ArrowRight: () => turnTo('right'), PageDown: forward, PageUp: backward,
      ...(!onButton && { ' ': e.shiftKey ? backward : forward }),
    }),
  };
  const act = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!act) {
    // Let the arrow keys scroll the strip even when a button has focus.
    if (scroll && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' '].includes(e.key) && !(onButton && e.key === ' ')) {
      e.preventDefault();
      const by = e.key.startsWith('Arrow') ? 120 : stage.clientHeight * 0.9;
      stage.scrollBy({ top: e.key.endsWith('Up') || e.shiftKey ? -by : by, behavior: still() || e.repeat ? 'instant' : 'smooth' });
    }
    return;
  }
  if (!$('r-grid').hidden && !['g', 'b'].includes(e.key.toLowerCase())) return;
  e.preventDefault();
  act();
});
