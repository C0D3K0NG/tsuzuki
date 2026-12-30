// MyAnimeList connection. Runs only in the background worker, so there is one
// writer. Rule for the user's real list: progress is only ever added. Scores,
// notes, lower counts and removals are never sent.
import { byIds } from './anilist.js';

const AUTH = 'https://myanimelist.net/v1/oauth2';
const API = 'https://api.myanimelist.net/v2';
const local = chrome.storage.local;

/* ---------- sign-in secrets ----------
   Kept in the extension's own database rather than chrome.storage, which
   the script running on Crunchyroll pages can also read. */
const db = new Promise((ok, fail) => {
  const req = indexedDB.open('tsuzuki-auth', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
async function kv(mode, fn) {
  const tx = (await db).transaction('kv', mode);
  const req = fn(tx.objectStore('kv'));
  return new Promise((ok, fail) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => fail(tx.error); });
}
const getAuth = () => kv('readonly', s => s.get('auth'));
const setAuth = auth => kv('readwrite', s => auth ? s.put(auth, 'auth') : s.delete('auth'));

const info = async () => (await local.get('mal')).mal;
const setInfo = async patch => local.set({ mal: { ...await info(), ...patch } });

class SignedOut extends Error {}

/* ---------- OAuth ---------- */
const random = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' })[c]);

async function askToken(params) {
  let res;
  try { res = await fetch(`${AUTH}/token`, { method: 'POST', body: new URLSearchParams(params) }); }
  catch { throw new Error('Could not reach MyAnimeList. Check your connection and try again.'); }
  if (res.status === 400 || res.status === 401) throw new SignedOut('MyAnimeList did not accept the sign-in. Check the client ID, then connect again.');
  if (!res.ok) throw new Error(`MyAnimeList returned an error (${res.status}). Try again later.`);
  const t = await res.json();
  return { clientId: params.client_id, access: t.access_token, refresh: t.refresh_token, until: Date.now() + t.expires_in * 1000 };
}

async function connect(clientId) {
  clientId = String(clientId || '').trim();
  if (!/^[0-9a-f]{32}$/i.test(clientId)) throw new Error('That does not look like a client ID. It is 32 letters and numbers.');
  const redirect = chrome.identity.getRedirectURL();
  const verifier = random(64), state = random(16);
  // MyAnimeList only supports the "plain" challenge, so it equals the verifier.
  const url = `${AUTH}/authorize?` + new URLSearchParams({
    response_type: 'code', client_id: clientId, state, redirect_uri: redirect, code_challenge: verifier, code_challenge_method: 'plain',
  });
  let back;
  try { back = new URL(await chrome.identity.launchWebAuthFlow({ url, interactive: true })); }
  catch { throw new Error('Sign-in did not finish. If MyAnimeList showed an error, check the client ID and redirect URL.'); }
  if (back.searchParams.get('state') !== state) throw new Error('The sign-in reply did not match the request. Try again.');
  const code = back.searchParams.get('code');
  if (!code) throw new Error('MyAnimeList did not allow access.');
  await setAuth(await askToken({ client_id: clientId, grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect }));
  const me = await api('GET', '/users/@me');
  const old = await info();
  // A different account starts with a clean record of what was sent.
  if (old?.name !== me.name) await local.remove('malSynced');
  await local.set({ mal: { name: me.name, connected: true, auto: old?.auto ?? true, error: '' } });
}

async function disconnect() {
  await setAuth(null);
  await local.remove(['mal', 'malSynced', 'malWatching']);
}

let refreshing;
async function token(force) {
  const auth = await getAuth();
  if (!auth) throw new SignedOut('Connect to MyAnimeList first.');
  if (!force && auth.until > Date.now() + 60000) return auth.access;
  refreshing ??= askToken({ client_id: auth.clientId, grant_type: 'refresh_token', refresh_token: auth.refresh })
    .then(async next => { await setAuth(next); return next.access; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function api(method, path, body, retried) {
  const access = await token(retried);
  let res;
  try {
    res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${access}` }, body: body && new URLSearchParams(body) });
  } catch { throw new Error('Could not reach MyAnimeList. Your progress will be sent later.'); }
  if (res.status === 401) {
    if (!retried) return api(method, path, body, true);
    throw new SignedOut('Your MyAnimeList sign-in has expired. Connect again.');
  }
  if (!res.ok) throw Object.assign(new Error(`MyAnimeList returned an error (${res.status}). Try again later.`), { status: res.status });
  return res.json();
}

/* ---------- what should be on the list ---------- */
export const seasonKey = e => `link:${e.seriesId}|${e.season}`;

// Highest finished episode, counted the way MyAnimeList numbers the season.
export function episodesDone(eps, link) {
  const done = eps.filter(e => e.done).map(e => e.number == null ? 1 : Math.floor(e.number) - (link.first - 1));
  return Math.max(0, ...done);
}

function wanted(all) {
  const list = [];
  const seasons = {};
  for (const [k, v] of Object.entries(all)) {
    if (k.startsWith('ep:')) (seasons[seasonKey(v)] ??= []).push(v);
    if (k.startsWith('manga:') && v.mal) {
      const where = v.list || (v.chapter > 0 ? 'reading' : 'planned');
      list.push({ kind: 'manga', id: v.mal, title: v.title, n: Math.floor(v.chapter || 0), finished: where === 'finished' });
    }
  }
  // Sub and dub seasons can share one MyAnimeList entry: the furthest wins.
  const anime = new Map();
  for (const [k, eps] of Object.entries(seasons)) {
    const link = all[k];
    const n = link && episodesDone(eps, link);
    if (n > (anime.get(link?.mal)?.n || 0)) anime.set(link.mal, { kind: 'anime', id: link.mal, title: link.title, n });
  }
  return [...anime.values(), ...list];
}

// Decide the update, or null when the list is already as far along.
export function decide(want, mine, total) {
  const anime = want.kind === 'anime';
  if (total && want.n > total) return { problem: `${want.title}: you are on ${want.n}, but MyAnimeList lists only ${total}.${anime ? ' Check the match.' : ''}` };
  if (mine && (mine.status === 'completed' || mine.is_rewatching || mine.is_rereading)) return null;
  const have = (anime ? mine?.num_episodes_watched : mine?.num_chapters_read) || 0;
  const complete = total > 0 && (want.n >= total || want.finished);
  const n = complete ? total : want.n;
  if (mine && !complete && n <= have) return null;
  const status = complete ? 'completed' : n === 0 ? 'plan_to_read' : anime ? 'watching' : 'reading';
  return { body: { status, [anime ? 'num_watched_episodes' : 'num_chapters_read']: n } };
}

// Entries saved before this feature don't know their MyAnimeList id yet.
async function addIds() {
  const old = Object.entries(await local.get(null)).filter(([k, v]) => k.startsWith('manga:') && v.mal === undefined);
  for (let i = 0; i < old.length; i += 50) {
    const found = new Map((await byIds('id', old.slice(i, i + 50).map(([, v]) => v.id))).map(m => [m.id, m.mal]));
    for (const [k, v] of old.slice(i, i + 50)) {
      const now = (await local.get(k))[k]; // it may have changed meanwhile
      if (now) await local.set({ [k]: { ...now, mal: found.get(v.id) ?? null } });
    }
  }
}

async function sync() {
  if (!(await info())?.connected) return { sent: 0 };
  const problems = [];
  let sent = 0;
  try {
    await addIds();
    const all = await local.get(null);
    const synced = all.malSynced || {};
    for (const want of wanted(all)) {
      const key = `${want.kind}:${want.id}`, mark = `${want.n}${want.finished ? '!' : ''}`;
      if (synced[key] === mark) continue;
      const count = want.kind === 'anime' ? 'num_episodes' : 'num_chapters';
      try {
        const now = await api('GET', `/${want.kind}/${want.id}?fields=my_list_status,${count}`);
        const plan = decide(want, now.my_list_status, now[count]);
        if (plan?.problem) { problems.push(plan.problem); continue; }
        if (plan) { await api('PATCH', `/${want.kind}/${want.id}/my_list_status`, plan.body); sent++; }
      } catch (e) {
        if (e.status !== 404) throw e;
        problems.push(`${want.title}: not found on MyAnimeList.`);
        continue;
      }
      synced[key] = mark;
      await local.set({ malSynced: synced });
    }
    await setInfo({ last: Date.now(), error: problems.join('\n') });
  } catch (e) {
    await setInfo({ error: e.message, ...(e instanceof SignedOut && { connected: false }) });
    throw e;
  }
  return { sent };
}

/* ---------- reading from MyAnimeList ---------- */
async function pages(path) {
  const out = [];
  for (let offset = 0; ; offset += 500) {
    const page = await api('GET', `${path}&limit=500&offset=${offset}`);
    out.push(...page.data);
    if (!page.paging?.next || !page.data.length) return out;
  }
}

async function importManga() {
  const rows = (await pages('/users/@me/mangalist?fields=list_status')).filter(r => r.list_status.status !== 'dropped');
  const byMal = new Map(rows.map(r => [r.node.id, r.list_status]));
  const ids = [...byMal.keys()];
  let added = 0, updated = 0, found = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const items = await byIds('idMal', ids.slice(i, i + 50));
    found += items.length;
    const { malSynced = {}, ...have } = await local.get(['malSynced', ...items.map(m => `manga:${m.id}`)]);
    const put = {};
    for (const m of items) {
      const theirs = byMal.get(m.mal), mine = have[`manga:${m.id}`];
      const chapter = Math.max(theirs.num_chapters_read, mine?.chapter || 0);
      if (mine && chapter === mine.chapter && mine.mal) continue;
      const list = theirs.status === 'completed' ? 'finished' : chapter > 0 || theirs.status !== 'plan_to_read' ? 'reading' : 'planned';
      put[`manga:${m.id}`] = { ...m, chapter, list: mine?.list === 'finished' ? 'finished' : list, updated: Date.parse(theirs.updated_at) || Date.now() };
      mine ? updated++ : added++;
      // It came from there, so there is nothing to send back.
      if (chapter === theirs.num_chapters_read) malSynced[`manga:${m.mal}`] = `${Math.floor(chapter)}${put[`manga:${m.id}`].list === 'finished' ? '!' : ''}`;
    }
    await local.set({ ...put, malSynced });
  }
  return { added, updated, missing: ids.length - found };
}

async function watching() {
  const rows = await pages('/users/@me/animelist?status=watching&sort=list_updated_at&fields=list_status,num_episodes');
  await local.set({ malWatching: rows.slice(0, 40).map(({ node, list_status: s }) => ({
    id: node.id, title: node.title, cover: node.main_picture?.large || node.main_picture?.medium || '', total: node.num_episodes || 0, seen: s.num_episodes_watched,
  })) });
}

/* ---------- one job at a time ---------- */
let queue = Promise.resolve();
const inOrder = job => { const run = queue.then(job); queue = run.catch(() => {}); return run; };

const JOBS = {
  connect: async m => { await connect(m.clientId); watching().catch(() => {}); if ((await info()).auto) inOrder(sync).catch(() => {}); },
  disconnect, importManga, watching,
  sync: async () => { const r = await sync(); await watching().catch(() => {}); return r; },
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only Tsuzuki's own page may ask, never a script on a website.
  if (msg?.type !== 'mal' || !sender.url?.startsWith(chrome.runtime.getURL('')) || !Object.hasOwn(JOBS, msg.job)) return;
  inOrder(() => JOBS[msg.job](msg)).then(value => reply({ value }), e => reply({ error: e.message }));
  return true;
});

const auto = async () => { const i = await info(); if (i?.connected && i.auto) inOrder(sync).catch(() => {}); };
let timer;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const matters = Object.entries(changes).some(([k, { oldValue: a, newValue: b }]) =>
    k.startsWith('ep:') ? b && Boolean(a?.done) !== b.done
      : k.startsWith('link:') ? b
      : k.startsWith('manga:') ? b && (a?.chapter !== b.chapter || a?.list !== b.list)
      : k === 'mal' && b?.auto && a && !a.auto);
  // Wait a moment so quick +1 taps become one update.
  if (matters) { clearTimeout(timer); timer = setTimeout(auto, 3000); }
});
chrome.runtime.onStartup.addListener(auto);
