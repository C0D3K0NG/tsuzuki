// Official places to read manga without paying. The list itself is in
// sites.json: edit it there, or run "Add manga site.cmd". Only publishers,
// licensed platforms, creator-run sites and libraries belong in it.
//   kind    all = everything free, some = part of the catalogue, library = needs a library card
//   id      AniList's id for the site, which lets Discover list its catalogue
//   search  the site's search address, with {title} where the title goes
import sites from './sites.json' with { type: 'json' };

export const SOURCES = sites.map(s => ({
  ...s, find: s.search && (title => s.search.replace('{title}', () => encodeURIComponent(title))),
}));
export const KINDS = { all: 'All free', some: 'Some free', library: 'Library card' };
export const isFree = link => SOURCES.some(s => s.name === link.site && s.lang === 'English');
export const siteNote = site => SOURCES.find(s => s.name === site)?.note || '';
