// Official sites where at least some chapters can be read without paying.
export const FREE = {
  'MANGA Plus': 'Usually the first and latest chapters are free',
  'VIZ': 'Selected chapters are free in supported countries',
  'K MANGA': 'Selected chapters are free in supported countries',
  'WEBTOON': 'Many series are free to read',
  'WEBTOONS': 'Many series are free to read',
  'Tapas': 'Opening chapters are usually free',
};

const FIELDS = 'id title{romaji english} chapters status coverImage{large} externalLinks{site url type language isDisabled}';
const STATUS = { RELEASING: 'Ongoing', FINISHED: 'Complete', HIATUS: 'On hiatus', CANCELLED: 'Cancelled', NOT_YET_RELEASED: 'Not out yet' };

async function ask(args, variables) {
  let res;
  try {
    res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: args, variables }),
    });
  } catch { throw new Error('Could not reach AniList. Check your connection and try again.'); }
  if (res.status === 429) throw new Error('AniList is limiting requests. Try again in a minute.');
  if (!res.ok) throw new Error(`AniList returned an error (${res.status}). Try again later.`);
  return (await res.json()).data.Page.media.map(tidy);
}

function tidy(m) {
  const all = m.externalLinks.filter(l => l.type === 'STREAMING' && !l.isDisabled);
  const english = all.filter(l => !l.language || l.language === 'English');
  const seen = new Set();
  const links = (english.length ? english : all)
    .sort((a, b) => Boolean(FREE[b.site]) - Boolean(FREE[a.site]))
    .filter(l => !seen.has(l.site) && seen.add(l.site))
    .slice(0, 6)
    .map(({ site, url, language }) => ({ site, url: url.replace(/^http:/, 'https:'), language }));
  return { id: m.id, title: m.title.english || m.title.romaji, chapters: m.chapters, status: STATUS[m.status] || '', cover: m.coverImage.large, links };
}

// Titles you can actually read come before one-shots and spin-offs with no links.
export const search = async text => (await ask(
  `query($q:String){Page(perPage:12){media(search:$q,type:MANGA,format_not:NOVEL,isAdult:false){${FIELDS}}}}`, { q: text }))
  .sort((a, b) => Boolean(b.links.length) - Boolean(a.links.length));

export const trending = async () => (await ask(
  `{Page(perPage:50){media(sort:TRENDING_DESC,type:MANGA,format_not:NOVEL,isAdult:false){${FIELDS}}}}`))
  .filter(m => m.links.some(l => FREE[l.site])).slice(0, 12);
