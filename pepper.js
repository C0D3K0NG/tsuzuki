// Pepper&Carrot by David Revoy, CC BY 4.0. The author publishes the page
// images openly, so it can be read inside the extension.
const ROOT = 'https://www.peppercarrot.com/0_sources';
let list;

export function episodes() {
  list ??= fetch(`${ROOT}/episodes.json`).then(r => { if (!r.ok) throw 0; return r.json(); })
    .catch(() => { list = null; throw new Error('Could not reach peppercarrot.com. Try again later.'); });
  return list;
}
const image = (ep, lang, page) =>
  `${ROOT}/${ep.name}/low-res/${lang}_Pepper-and-Carrot_by-David-Revoy_E${ep.name.slice(2, 4)}${page}.jpg`;

export const cover = (ep, lang) => image(ep, lang, '');
export const title = ep => `${+ep.name.slice(2, 4)}. ${ep.name.slice(5).replace(/-s(?=-|$)/g, '’s').replaceAll('-', ' ')}`;
export const bookId = (ep, lang) => `pc:${lang}:${ep.name}`;
export const toBook = (ep, lang) => ({
  id: bookId(ep, lang),
  title: `Pepper&Carrot ${title(ep)}`,
  cover: cover(ep, lang),
  defaults: { rtl: false },
  pages: Array.from({ length: ep.total_pages + 1 }, (_, i) => ({ url: image(ep, lang, `P${String(i).padStart(2, '0')}`) })),
});
