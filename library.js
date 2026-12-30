import { browse, GENRES } from './anilist.js';
import { SOURCES, KINDS, isFree, siteNote } from './sources.js';
import * as pepper from './pepper.js';
import { allBooks, addBook, removeBook } from './books.js';
import { openReader } from './reader.js';
import { listPages, isImage } from './zip.js';

const store = chrome.storage.local;
const $ = id => document.getElementById(id);

// Everything on screen is built as DOM nodes, never as HTML strings, because
// titles and links come from other sites.
function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const safe = url => { try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; } };
// Covers from slow sites load a few at a time and wait while the reader is
// open, so they never hold up the page being read.
const waiting = [];
let loading = 0;
const seen = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting) { seen.unobserve(target); waiting.push(target); }
  pump();
}, { rootMargin: '200px' });
function pump() {
  while (loading < 3 && waiting.length && $('reader').hidden) {
    const el = waiting.shift();
    if (!el.isConnected) continue;
    loading++;
    el.onload = el.onerror = () => { loading--; pump(); };
    el.src = el.dataset.src;
  }
}
function slowImg(url, cls) {
  const el = h('img', { className: cls, alt: '' });
  el.dataset.src = url;
  seen.observe(el);
  return el;
}
const link = (text, url, cls = 'btn') => safe(url) && h('a', { className: cls, href: url, target: '_blank', rel: 'noreferrer' }, text);
const img = (url, cls) => h('img', { className: cls, src: safe(url) || (url?.startsWith('blob:') ? url : 'icon.png'), alt: '', loading: 'lazy' });
const button = (text, onclick, className = '') => h('button', { type: 'button', onclick, className }, text);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const number = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const bar = part => h('div', { className: 'track' }, Object.assign(h('i'), { style: `width:${Math.min(100, Math.max(0, part * 100))}%` }));
const empty = text => h('p', { className: 'empty' }, text);

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}

async function load(prefix) {
  return Object.entries(await store.get(null)).filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
}

/* ---------- tabs ---------- */
const TABS = ['anime', 'library', 'discover', 'sources'];
function go(tab) {
  document.body.dataset.tab = tab;
  for (const t of TABS) $(t).hidden = t !== tab;
  for (const b of document.querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === tab);
  history.replaceState(null, '', `#${tab}`);
  if (tab === 'discover' && !$('results').children.length) discover();
  if (tab === 'sources') renderPepper();
}
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });

function chips(box, options, pick) {
  box.replaceChildren(...Object.entries(options).map(([value, text], i) => {
    const b = button(text, () => {
      for (const c of box.children) c.setAttribute('aria-pressed', c === b);
      pick(value);
    });
    b.setAttribute('aria-pressed', i === 0);
    return b;
  }));
}

/* ---------- anime ---------- */
const epLabel = e => [e.number != null && `E${e.number}`, e.title].filter(Boolean).join(' · ');
const opened = new Set();

async function renderAnime() {
  const eps = await load('ep:');
  const shows = new Map();
  for (const e of eps) {
    if (!shows.has(e.seriesId)) shows.set(e.seriesId, []);
    shows.get(e.seriesId).push(e);
  }
  const done = eps.filter(e => e.done).length;
  const hours = eps.reduce((sum, e) => sum + (e.done ? e.dur : e.pos), 0) / 3600;
  $('stats').hidden = $('anime-tools').hidden = !eps.length;
  $('stats').replaceChildren(h('b', {}, String(done)), ` finished, `, h('b', {}, hours.toFixed(1)), ` hours, `, h('b', {}, String(shows.size)), shows.size === 1 ? ' show' : ' shows');

  const wanted = $('anime-filter').value.trim().toLowerCase();
  const list = [...shows.values()]
    .map(s => s.sort((a, b) => b.updated - a.updated))
    .filter(s => s[0].series.toLowerCase().includes(wanted))
    .sort((a, b) => b[0].updated - a[0].updated);

  if (!eps.length) {
    return $('shows').replaceChildren(h('h2', {}, 'Nothing recorded yet'),
      empty('Play an episode on Crunchyroll in this browser. It appears here after about 20 seconds, along with where you stopped.'),
      h('p', {}, link('Open Crunchyroll', 'https://www.crunchyroll.com/', 'btn main')));
  }
  $('shows').replaceChildren(...(list.length ? list.map(showCard) : [empty('No show matches that filter.')]));
}

function showCard(eps) {
  const now = eps[0];
  const left = Math.max(1, Math.round((now.dur - now.pos) / 60));
  const box = h('details', { open: opened.has(now.seriesId) },
    h('summary', {}, `${plural(eps.length, 'episode')} recorded`),
    h('ul', { className: 'eps' }, eps.map(e => h('li', {},
      h('input', { type: 'checkbox', checked: e.done, ariaLabel: `Finished: ${epLabel(e)}`,
        onchange: ev => store.set({ [`ep:${e.id}`]: { ...e, done: ev.target.checked } }) }),
      link([e.season, epLabel(e)].filter(Boolean).join(', '), e.url, ''),
      h('time', {}, new Date(e.updated).toLocaleDateString()),
      button('Remove', () => store.remove(`ep:${e.id}`), 'quiet')))));
  box.ontoggle = () => opened[box.open ? 'add' : 'delete'](now.seriesId);

  return h('article', { className: 'show' },
    img(now.thumb, 'thumb'),
    h('div', { className: 'body' },
      h('h3', {}, now.series),
      h('p', { className: 'meta' }, `${epLabel(now)}. ${now.done ? 'Finished' : `${left} min left`}`),
      bar(now.done ? 1 : now.pos / now.dur),
      h('div', { className: 'row' },
        now.done ? link('Open show', now.seriesUrl, 'btn main') : link('Continue episode', now.url, 'btn main'),
        button('Find the manga', () => { $('search').value = now.series; $('f-site').value = 'any'; $('f-genre').value = ''; discover(); go('discover'); })),
      box));
}
$('anime-filter').oninput = renderAnime;

/* ---------- manga cards ---------- */
const officialLinks = links => h('div', { className: 'links' }, links.map(l => {
  const a = link(l.site + (l.language && l.language !== 'English' ? ` (${l.language})` : ''), l.url, isFree(l) ? 'btn main' : 'btn');
  if (a) a.title = siteNote(l.site);
  return a;
}));
const LISTS = { reading: 'Reading', planned: 'Planned', finished: 'Finished' };
const listOf = m => m.list || (m.chapter > 0 ? 'reading' : 'planned');
const saveManga = (m, patch) => store.set({ [`manga:${m.id}`]: { chapter: 0, ...m, ...patch, updated: Date.now() } });

function addButton(m, saved) {
  const b = button(saved ? 'On your list' : 'Add to list', async () => {
    const key = `manga:${m.id}`;
    if (!(await store.get(key))[key]) { await saveManga(m, { list: 'planned' }); toast(`${m.title} added to your reading list.`); }
    b.textContent = 'On your list';
    b.disabled = true;
  });
  b.disabled = Boolean(saved);
  return b;
}
const facts = m => [m.status, m.year, m.chapters && plural(m.chapters, 'chapter'), m.score && `${m.score}% rating`].filter(Boolean).join(', ');
const coverButton = m => h('button', { type: 'button', className: 'open', ariaLabel: `Details for ${m.title}`, onclick: () => showDetail(m) }, img(m.cover, 'cover'));

function foundCard(m, saved) {
  return h('article', { className: 'manga' }, coverButton(m), h('div', {},
    h('h3', {}, m.title),
    h('p', { className: 'meta' }, facts(m)),
    m.links.length ? officialLinks(m.links.slice(0, 4)) : h('p', { className: 'meta' }, 'No official online edition listed.'),
    h('div', { className: 'count' }, addButton(m, saved), button('Details', () => showDetail(m), 'quiet'))));
}

function savedCard(m) {
  const set = n => {
    const chapter = Math.max(0, n);
    const list = m.chapters && chapter >= m.chapters ? 'finished' : chapter > 0 ? 'reading' : listOf(m);
    saveManga(m, { chapter, list });
  };
  const pick = h('select', { ariaLabel: `List for ${m.title}`, onchange: e => saveManga(m, { list: e.target.value }) },
    Object.entries(LISTS).map(([value, text]) => h('option', { value, selected: value === listOf(m) }, text)));
  return h('article', { className: 'manga' }, coverButton(m), h('div', {},
    h('h3', {}, m.title),
    h('p', { className: 'meta' }, facts(m)),
    m.chapters ? bar(m.chapter / m.chapters) : null,
    h('div', { className: 'count' }, 'Chapter',
      h('input', { type: 'number', min: 0, step: 'any', value: m.chapter, ariaLabel: `Last chapter read of ${m.title}`, onchange: e => set(+e.target.value || 0) }),
      button('+1', () => set(Math.floor(m.chapter) + 1)), pick),
    officialLinks(m.links.slice(0, 3))));
}

const siteSearches = title => SOURCES.filter(s => s.find).map(s =>
  link(s.name + (s.lang === 'English' ? '' : ` (${s.lang})`), s.find(title)));

async function showDetail(m) {
  const key = `manga:${m.id}`;
  const saved = (await store.get(key))[key];
  const box = $('detail');
  const heading = h('h2', { id: 'd-title' }, m.title);
  box.replaceChildren(h('div', { className: 'detail' },
    img(m.cover, 'cover'),
    h('div', {}, heading,
      m.native && h('p', { className: 'meta', lang: 'ja' }, m.native),
      h('p', { className: 'meta' }, facts(m)),
      m.genres?.length ? h('p', { className: 'meta' }, m.genres.join(', ')) : null,
      h('p', { className: 'about' }, m.about || 'No description available.'),
      h('h4', {}, 'Read on official sites'),
      m.links.length ? officialLinks(m.links) : h('p', { className: 'meta' }, 'None listed for this title.'),
      h('h4', {}, 'Search other free sites'),
      h('div', { className: 'links' }, siteSearches(m.title)),
      h('div', { className: 'count' }, addButton(m, saved),
        saved && button('Remove from list', async () => { await store.remove(key); box.close(); toast(`${m.title} removed.`); }, 'quiet'),
        link('AniList page', `https://anilist.co/manga/${+m.id}`),
        button('Close', () => box.close())))));
  box.showModal();
}
$('detail').onclick = e => { if (e.target === $('detail')) $('detail').close(); };

/* ---------- reading list ---------- */
let listFilter = 'all';
chips($('status-chips'), { all: 'All', ...LISTS }, v => { listFilter = v; renderReading(); });
$('list-sort').onchange = () => renderReading();

async function renderReading() {
  const all = await load('manga:');
  const by = { updated: (a, b) => b.updated - a.updated, title: (a, b) => number.compare(a.title, b.title), score: (a, b) => (b.score || 0) - (a.score || 0) }[$('list-sort').value];
  const list = all.filter(m => listFilter === 'all' || listOf(m) === listFilter).sort(by);
  $('reading').replaceChildren(...(list.length ? list.map(savedCard)
    : all.length ? [empty('Nothing in this list.')]
    : [h('div', { className: 'empty' }, h('p', {}, 'Keep your chapter count and official links together here.'), button('Find something to read', () => go('discover'), 'main'))]));
}

/* ---------- discover ---------- */
$('f-site').append(h('option', { value: 'free' }, 'Any free English site'), h('option', { value: 'any' }, 'Everything'),
  ...['English', 'Japanese'].map(lang => h('optgroup', { label: lang },
    SOURCES.filter(s => s.id && s.lang === lang).map(s => h('option', { value: s.id }, s.name)))));
$('f-genre').append(...GENRES.map(g => h('option', { value: g }, g)));

let run = 0, nextPage = 1;
async function discover(more = false) {
  const mine = ++run;
  const q = $('search').value.trim();
  const ask = { q, site: $('f-site').value, genre: $('f-genre').value, sort: $('f-sort').value, page: more ? nextPage : 1 };
  const where = $('f-site').selectedOptions[0].textContent;
  $('f-sort').disabled = Boolean(q);
  $('results-title').textContent = q ? `Results for “${q}”` : `${$('f-sort').selectedOptions[0].textContent}${ask.genre ? ` ${ask.genre.toLowerCase()}` : ''}${ask.site === 'any' ? '' : ` on ${where.replace(/^Any/, 'any')}`}`;
  if (!more) $('results').replaceChildren(empty('Loading…'));
  $('more').disabled = true;
  try {
    const [{ items, more: hasMore }, saved] = await Promise.all([browse(ask), load('manga:')]);
    if (mine !== run) return;
    const have = new Set(saved.map(m => m.id));
    const cards = items.map(m => foundCard(m, have.has(m.id)));
    if (more) $('results').append(...cards);
    else $('results').replaceChildren(...(cards.length ? cards : [h('div', { className: 'empty' },
      h('p', {}, 'No manga found. Try the Japanese title, or look beyond free sites.'),
      ask.site !== 'any' && button('Search everything', () => { $('f-site').value = 'any'; discover(); }))]));
    nextPage = ask.page + 1;
    $('more').hidden = !hasMore || !items.length;
  } catch (e) {
    if (mine !== run) return;
    if (more) toast(e.message);
    else { $('results').replaceChildren(h('div', { className: 'empty' }, h('p', {}, e.message), button('Try again', () => discover()))); $('more').hidden = true; }
  }
  $('more').disabled = false;
}
$('search-form').onsubmit = e => { e.preventDefault(); discover(); };
for (const id of ['f-site', 'f-genre', 'f-sort']) $(id).onchange = () => discover();
$('more').onclick = () => discover(true);

/* ---------- free sites ---------- */
function renderSources(filter = 'every') {
  const list = SOURCES.filter(s => filter === 'every' || s.kind === filter || s.lang === filter);
  $('source-list').replaceChildren(...list.map(s => h('article', { className: 'source' },
    h('h3', {}, s.name),
    h('p', { className: 'meta' }, h('span', { className: 'badge' }, KINDS[s.kind]), ` ${s.lang}, by ${s.by}`),
    h('p', {}, s.note),
    h('div', { className: 'links' },
      s.here && button('Read here', () => $('pepper').scrollIntoView({ block: 'center' }), 'main'),
      s.id && button('Browse titles', () => { $('search').value = ''; $('f-genre').value = ''; $('f-site').value = s.id; discover(); go('discover'); scrollTo(0, 0); }),
      link('Open site', s.url)))));
}
chips($('source-chips'), { every: 'All', English: 'English', Japanese: 'Japanese', all: 'All free', library: 'Library card' }, renderSources);
$('find-form').onsubmit = e => {
  e.preventDefault();
  const title = $('find').value.trim();
  $('find-links').hidden = !title;
  $('find-links').replaceChildren(...siteSearches(title), button('Look up in Discover', () => { $('search').value = title; $('f-site').value = 'any'; discover(); go('discover'); }));
};

/* ---------- Pepper&Carrot, read in place ---------- */
const langName = code => { try { const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(code); return n === code ? null : n; } catch { return null; } };
// The project's own codes that differ from the standard ones.
const PC_LANGS = { cn: 'Chinese', kr: 'Korean' };
let pcReady = false;
async function renderPepper() {
  try {
    const eps = await pepper.episodes();
    if (!pcReady) {
      const known = ['en', 'hi', 'ja', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'id', 'bn', 'ta', 'ml', 'cn', 'kr', 'vi', 'pl', 'tr', 'nl', 'ar'];
      const count = l => eps.filter(e => e.translated_languages.includes(l)).length;
      $('pc-lang').replaceChildren(...known.filter(count).map(l => h('option', { value: l }, `${PC_LANGS[l] || langName(l) || l} (${plural(count(l), 'episode')})`)));
      $('pc-lang').value = (await store.get('pcLang')).pcLang || 'en';
      pcReady = true;
    }
    const lang = $('pc-lang').value;
    const list = eps.filter(e => e.translated_languages.includes(lang));
    const marks = await store.get(list.map(e => `mark:${pepper.bookId(e, lang)}`));
    $('pepper').replaceChildren(...list.map(e => {
      const m = marks[`mark:${pepper.bookId(e, lang)}`];
      return poster(pepper.cover(e, lang), pepper.title(e), m, () => readPepper(e.name, lang));
    }));
  } catch (e) { $('pepper').replaceChildren(empty(e.message)); }
}
$('pc-lang').onchange = async () => { await store.set({ pcLang: $('pc-lang').value }); renderPepper(); };

function poster(cover, title, mark, open) {
  return h('button', { type: 'button', className: 'poster', onclick: () => Promise.resolve(open()).catch(e => toast(e.message)) },
    cover?.startsWith('https:') ? slowImg(cover, 'cover') : img(cover, 'cover'), h('h3', {}, title),
    mark && h('p', { className: 'meta' }, mark.done ? 'Finished' : `Page ${mark.page + 1} of ${mark.total}`),
    mark && bar(mark.done ? 1 : (mark.page + 1) / mark.total));
}
async function readPepper(name, lang) {
  const eps = (await pepper.episodes()).filter(e => e.translated_languages.includes(lang));
  const i = eps.findIndex(e => e.name === name);
  if (i < 0) throw new Error('That episode is not available in this language.');
  const after = eps[i + 1];
  await openReader(pepper.toBook(eps[i], lang), {
    onClose: renderShelves,
    next: after && { title: pepper.title(after), open: () => readPepper(after.name, lang).catch(e => toast(e.message)) },
  });
}

/* ---------- own files and the continue shelf ---------- */
let coverUrls = [];
const stem = title => title.replace(/[\s_.-]*\d+(\.\d+)?\D*$/, '').toLowerCase();

function readBook(book, books) {
  const next = books[books.indexOf(book) + 1];
  const same = next && stem(next.title) === stem(book.title);
  return openReader(book, { onClose: renderShelves, next: same && { title: next.title, open: () => readBook(next, books).catch(e => toast(e.message)) } });
}

async function renderShelves() {
  pump();
  const books = (await allBooks()).sort((a, b) => number.compare(a.title, b.title));
  const all = await store.get(null);
  const old = coverUrls;
  coverUrls = [];
  const covers = new Map(books.map(b => {
    const url = b.cover && URL.createObjectURL(b.cover);
    if (url) coverUrls.push(url);
    return [b.id, url];
  }));

  $('books').replaceChildren(...(books.length ? books.map(b => {
    const mark = all[`mark:${b.id}`];
    const started = mark && (mark.page > 0 || mark.done);
    return h('article', { className: 'manga' }, img(covers.get(b.id), 'cover'), h('div', {},
      h('h3', {}, b.title),
      h('p', { className: 'meta' }, mark?.done ? `Finished, ${plural(b.pages.length, 'page')}` : started ? `Page ${mark.page + 1} of ${b.pages.length}` : plural(b.pages.length, 'page')),
      started && bar(mark.done ? 1 : (mark.page + 1) / b.pages.length),
      h('div', { className: 'links' },
        button(mark?.done ? 'Read again' : started ? 'Continue' : 'Read', () => readBook(b, books).catch(e => toast(e.message)), 'main'),
        button('Remove', async () => {
          if (!confirm(`Remove “${b.title}” from Tsuzuki? The original file on your computer is not touched.`)) return;
          await removeBook(b.id); await store.remove(`mark:${b.id}`); renderShelves();
        }, 'quiet'))));
  }) : [empty('Drop CBZ or ZIP files here, or use the buttons. Files stay on this computer.')]));

  const going = Object.entries(all)
    .filter(([k, m]) => k.startsWith('mark:') && m.page > 0 && !m.done && m.total)
    .sort(([, a], [, b]) => b.updated - a.updated)
    .map(([k, m]) => {
      const id = k.slice(5);
      const pc = /^pc:([a-z]+):(ep\d+_.+)$/.exec(id);
      if (pc) return poster(pepper.cover({ name: pc[2] }, pc[1]), m.title, m, () => readPepper(pc[2], pc[1]));
      const book = books.find(b => b.id === id);
      return book && poster(covers.get(id), book.title, m, () => readBook(book, books));
    }).filter(Boolean).slice(0, 12);
  $('continue-wrap').hidden = !going.length;
  $('continue').replaceChildren(...going);
  old.forEach(URL.revokeObjectURL);
  if (!$('sources').hidden) renderPepper();
}

async function addFiles(jobs) {
  const failed = [];
  for (const [title, job] of jobs) {
    toast(`Adding ${title}…`);
    try { await addBook(title, await job()); }
    catch (e) { failed.push(`${title}: ${e.message}`); }
  }
  const added = jobs.length - failed.length;
  toast([added && `${plural(added, 'book')} added.`, ...failed].filter(Boolean).join(' '));
  renderShelves();
}
const archives = files => files.map(f => [f.name.replace(/\.(cbz|zip)$/i, ''), async () => ({ file: f, pages: await listPages(f) })]);
$('add-cbz').onclick = () => $('cbz-file').click();
$('add-folder').onclick = () => $('folder-file').click();
$('cbz-file').onchange = async e => { const files = [...e.target.files]; await addFiles(archives(files)); e.target.value = ''; };
$('folder-file').onchange = async e => {
  const files = [...e.target.files].filter(f => isImage(f.name));
  if (!files.length) toast('That folder has no images.');
  else await addFiles([[files[0].webkitRelativePath.split('/')[0] || 'Folder', async () =>
    ({ pages: files.map(f => ({ name: f.webkitRelativePath || f.name, blob: f })) })]]);
  e.target.value = '';
};
// Dropping anywhere on the page works, and never navigates away from it.
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); $('drop').classList.add('over'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', e => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  $('drop').classList.remove('over');
  const files = [...e.dataTransfer.files].filter(f => /\.(cbz|zip)$/i.test(f.name));
  if (!files.length) return toast('Drop CBZ or ZIP files. For a folder, use Add image folder.');
  go('library');
  addFiles(archives(files));
});

/* ---------- backup ---------- */
$('export').onclick = async () => {
  const data = Object.fromEntries(Object.entries(await store.get(null)).filter(([k]) => /^(ep:|manga:|mark:pc:)/.test(k)));
  const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'tsuzuki', version: 1, data }, null, 1)], { type: 'application/json' }));
  h('a', { href: url, download: `tsuzuki-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async e => {
  try {
    const { app, data } = JSON.parse(await e.target.files[0].text());
    if (app !== 'tsuzuki' || !data) throw 0;
    const good = Object.entries(data).filter(([k, v]) => v &&
      (k.startsWith('ep:') ? k === `ep:${v.id}` && v.seriesId && typeof v.series === 'string' && v.dur > 0
        : k.startsWith('mark:pc:') ? Number.isInteger(v.page) && v.page >= 0 && v.total > 0 && typeof v.title === 'string'
        : k.startsWith('manga:') && k === `manga:${v.id}` && typeof v.title === 'string' && Array.isArray(v.links)));
    // Whichever copy is newer wins, so an old backup can't undo progress.
    const have = await store.get(good.map(([k]) => k));
    const newer = good.filter(([k, v]) => !(have[k]?.updated >= v.updated));
    await store.set(Object.fromEntries(newer));
    renderShelves();
    toast(`Restored ${plural(newer.length, 'entry').replace('entrys', 'entries')}.`);
  } catch { toast('That is not a Tsuzuki backup file.'); }
  e.target.value = '';
};

chrome.storage.onChanged.addListener(changes => {
  const keys = Object.keys(changes);
  if (keys.some(k => k.startsWith('ep:'))) renderAnime();
  if (keys.some(k => k.startsWith('manga:'))) renderReading();
});

renderAnime(); renderReading(); renderShelves(); renderSources();
const asked = location.hash.slice(1);
go(TABS.includes(asked) ? asked : asked === 'manga' ? 'library' : 'anime');
