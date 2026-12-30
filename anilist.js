import { SOURCES, isFree } from './sources.js';

export const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const STATUS = { RELEASING: 'Ongoing', FINISHED: 'Complete', HIATUS: 'On hiatus', CANCELLED: 'Cancelled', NOT_YET_RELEASED: 'Not out yet' };
const FREE_IDS = SOURCES.filter(s => s.id && s.lang === 'English').map(s => s.id);

const QUERY = `query($page:Int,$q:String,$genre:String,$sites:[Int],$sort:[MediaSort]){Page(page:$page,perPage:24){pageInfo{hasNextPage}
media(search:$q,genre:$genre,licensedById_in:$sites,sort:$sort,type:MANGA,format_not:NOVEL,isAdult:false){
id title{romaji english native} chapters status averageScore genres description(asHtml:false) startDate{year}
coverImage{large} externalLinks{site url type language isDisabled}}}}`;

// site: 'free' (any free English site), 'any', or an AniList site id
export async function browse({ q, genre, site = 'free', sort = 'TRENDING_DESC', page = 1 }) {
  const sites = site === 'any' ? undefined : site === 'free' ? FREE_IDS : [+site];
  let res;
  try {
    res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { page, q: q || undefined, genre: genre || undefined, sites, sort: q ? ['SEARCH_MATCH'] : [sort] } }),
    });
  } catch { throw new Error('Could not reach AniList. Check your connection and try again.'); }
  if (res.status === 429) throw new Error('AniList is limiting requests. Try again in a minute.');
  if (!res.ok) throw new Error(`AniList returned an error (${res.status}). Try again later.`);
  const { pageInfo, media } = (await res.json()).data.Page;
  const items = media.map(m => tidy(m, sites?.length === 1 && sites[0]));
  // Titles you can actually read come before one-shots with no links.
  if (q) items.sort((a, b) => Boolean(b.links.length) - Boolean(a.links.length));
  return { items, more: pageInfo.hasNextPage };
}

function tidy(m, siteId) {
  const wanted = SOURCES.find(s => s.id === siteId);
  const all = m.externalLinks.filter(l => l.type === 'STREAMING' && !l.isDisabled);
  const english = all.filter(l => !l.language || l.language === 'English');
  const pool = wanted?.lang === 'Japanese' ? all.filter(l => l.language === 'Japanese') : english.length ? english : all;
  const seen = new Set();
  const links = pool
    .sort((a, b) => isFree(b) - isFree(a))
    .filter(l => !seen.has(l.site) && seen.add(l.site))
    .slice(0, 8)
    .map(({ site, url, language }) => ({ site, url: url.replace(/^http:/, 'https:'), language }));
  return {
    id: m.id, title: m.title.english || m.title.romaji, native: m.title.native || '', chapters: m.chapters,
    status: STATUS[m.status] || '', score: m.averageScore, genres: m.genres, year: m.startDate?.year || null,
    about: (m.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim(),
    cover: m.coverImage.large, links,
  };
}
