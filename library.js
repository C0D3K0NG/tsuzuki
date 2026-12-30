import { search, trending, FREE } from './anilist.js';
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
const link = (text, url, cls = 'btn') => safe(url) && h('a', { className: cls, href: url, target: '_blank', rel: 'noreferrer' }, text);
const img = (url, cls) => h('img', { className: cls, src: safe(url) || (url?.startsWith('blob:') ? url : 'icon.png'), alt: '', loading: 'lazy' });
const button = (text, onclick, className = '') => h('button', { type: 'button', onclick, className }, text);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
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
function go(tab) {
  document.body.dataset.tab = tab;
  for (const t of ['anime', 'manga']) $(t).hidden = t !== tab;
  for (const b of document.querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === tab);
  history.replaceState(null, '', `#${tab}`);
  if (tab === 'manga') showTrending();
}
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });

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
      h('div', { className: 'track' }, Object.assign(h('i'), { style: `width:${now.done ? 100 : Math.min(100, now.pos / now.dur * 100)}%` })),
      h('div', { className: 'row' },
        now.done ? link('Open show', now.seriesUrl, 'btn main') : link('Continue episode', now.url, 'btn main'),
        button('Find the manga', () => { go('manga'); $('search').value = now.series; runSearch(now.series); })),
      box));
}
$('anime-filter').oninput = renderAnime;

/* ---------- manga: AniList ---------- */
const officialLinks = m => h('div', { className: 'links' }, m.links.map(l => {
  const a = link(l.site + (l.language && l.language !== 'English' ? ` (${l.language})` : ''), l.url, FREE[l.site] ? 'btn main' : 'btn');
  if (a && FREE[l.site]) a.title = FREE[l.site];
  return a;
}));

function mangaCard(m, saved) {
  const readable = m.links.length ? officialLinks(m) : h('p', { className: 'meta' }, 'No official online edition listed.');
  const update = patch => store.set({ [`manga:${m.id}`]: { ...m, chapter: 0, ...patch, updated: Date.now() } });
  let controls;
  if (saved) {
    const set = n => update({ chapter: Math.max(0, n) });
    controls = h('div', { className: 'count' }, 'Read to ch.',
      h('input', { type: 'number', min: 0, step: 'any', value: m.chapter, ariaLabel: `Last chapter read of ${m.title}`, onchange: e => set(+e.target.value || 0) }),
      button('+1', () => set(Math.floor(m.chapter) + 1)),
      button('Remove', () => store.remove(`manga:${m.id}`), 'quiet'));
  } else {
    controls = h('div', { className: 'count' }, button('Add to reading list', async () => {
      if ((await store.get(`manga:${m.id}`))[`manga:${m.id}`]) return toast('Already on your reading list.');
      await update({});
      toast(`${m.title} added to your reading list.`);
    }));
  }
  return h('article', { className: 'manga' }, img(m.cover, 'cover'), h('div', {},
    h('h3', {}, m.title),
    h('p', { className: 'meta' }, [m.status, m.chapters && plural(m.chapters, 'chapter')].filter(Boolean).join(', ')),
    readable, controls));
}

async function renderReading() {
  const list = (await load('manga:')).sort((a, b) => b.updated - a.updated);
  $('reading').replaceChildren(...(list.length ? list.map(m => mangaCard(m, true))
    : [empty('Search for a manga and add it here to keep your chapter count and its official links together.')]));
}

let searchRun = 0;
async function runSearch(text) {
  if (!text.trim()) return;
  const run = ++searchRun;
  $('results-wrap').hidden = false;
  $('results-title').textContent = `Results for “${text}”`;
  $('results').replaceChildren(empty('Searching…'));
  let cards;
  try {
    const found = await search(text);
    cards = found.length ? found.map(m => mangaCard(m)) : [empty('No manga found. Try the Japanese title or fewer words.')];
  } catch (e) { cards = [empty(e.message)]; }
  if (run === searchRun) $('results').replaceChildren(...cards);
}
$('search-form').onsubmit = e => { e.preventDefault(); runSearch($('search').value); };
$('results-close').onclick = () => { searchRun++; $('results-wrap').hidden = true; };

let trendingAsked = false;
async function showTrending() {
  if (trendingAsked) return;
  trendingAsked = true;
  $('trending').replaceChildren(empty('Loading…'));
  try { $('trending').replaceChildren(...(await trending()).map(m => mangaCard(m))); }
  catch (e) { trendingAsked = false; $('trending').replaceChildren(empty(e.message)); }
}

/* ---------- manga: own files ---------- */
let coverUrls = [];
async function renderBooks() {
  const books = (await allBooks()).sort((a, b) => b.added - a.added);
  const marks = await store.get(books.map(b => `mark:${b.id}`));
  coverUrls.forEach(URL.revokeObjectURL);
  coverUrls = [];
  $('books').replaceChildren(...(books.length ? books.map(b => {
    const page = marks[`mark:${b.id}`]?.page || 0;
    const url = b.cover && URL.createObjectURL(b.cover);
    if (url) coverUrls.push(url);
    return h('article', { className: 'manga' }, img(url, 'cover'), h('div', {},
      h('h3', {}, b.title),
      h('p', { className: 'meta' }, `Page ${page + 1} of ${b.pages.length}`),
      h('div', { className: 'links' },
        button(page ? 'Continue reading' : 'Read', () => openReader(b, renderBooks).catch(e => toast(e.message)), 'main'),
        button('Remove', async () => {
          if (!confirm(`Remove “${b.title}” from Tsuzuki? The original file on your computer is not touched.`)) return;
          await removeBook(b.id); await store.remove(`mark:${b.id}`); renderBooks();
        }, 'quiet'))));
  }) : [empty('Open manga you own or downloaded legally. Files stay on this computer.')]));
}

async function addFiles(jobs) {
  for (const [title, job] of jobs) {
    try { await addBook(title, await job()); toast(`${title} added.`); }
    catch (e) { toast(`${title}: ${e.message}`); }
  }
  renderBooks();
}
$('add-cbz').onclick = () => $('cbz-file').click();
$('add-folder').onclick = () => $('folder-file').click();
$('cbz-file').onchange = async e => {
  const files = [...e.target.files];
  await addFiles(files.map(f => [f.name.replace(/\.(cbz|zip)$/i, ''), async () => ({ file: f, pages: await listPages(f) })]));
  e.target.value = '';
};
$('folder-file').onchange = async e => {
  const files = [...e.target.files].filter(f => isImage(f.name));
  if (!files.length) toast('That folder has no images.');
  else await addFiles([[files[0].webkitRelativePath.split('/')[0] || 'Folder', async () =>
    ({ pages: files.map(f => ({ name: f.webkitRelativePath || f.name, blob: f })) })]]);
  e.target.value = '';
};

/* ---------- backup ---------- */
$('export').onclick = async () => {
  const data = Object.fromEntries(Object.entries(await store.get(null)).filter(([k]) => /^(ep|manga):/.test(k)));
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
        : k.startsWith('manga:') && k === `manga:${v.id}` && Array.isArray(v.links)));
    // Whichever copy is newer wins, so an old backup can't undo progress.
    const have = await store.get(good.map(([k]) => k));
    const newer = good.filter(([k, v]) => !(have[k]?.updated >= v.updated));
    await store.set(Object.fromEntries(newer));
    toast(`Restored ${plural(newer.length, 'entry').replace('entrys', 'entries')}.`);
  } catch { toast('That is not a Tsuzuki backup file.'); }
  e.target.value = '';
};

chrome.storage.onChanged.addListener(changes => {
  const keys = Object.keys(changes);
  if (keys.some(k => k.startsWith('ep:'))) renderAnime();
  if (keys.some(k => k.startsWith('manga:'))) renderReading();
});

renderAnime(); renderReading(); renderBooks();
go(location.hash === '#manga' ? 'manga' : 'anime');
