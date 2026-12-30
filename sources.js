// Official places to read manga without paying. Only publishers, licensed
// platforms, creator-run sites and libraries belong here: no scan sites.
//   kind   all = everything free, some = part of the catalogue, library = needs a library card
//   id     AniList's id for the site, which lets Discover list its catalogue
//   find   builds a search link; only set where the site's search accepts one
const q = encodeURIComponent;
export const SOURCES = [
  { name: 'MANGA Plus', url: 'https://mangaplus.shueisha.co.jp/', lang: 'English', kind: 'some', id: 42, by: 'Shueisha',
    note: 'Usually the first and latest three chapters of each series. The app has offered more.', find: t => `https://mangaplus.shueisha.co.jp/search_result?keyword=${q(t)}` },
  { name: 'MANGA MILLION', url: 'https://mangamillion.shueisha.co.jp/en', lang: 'English', kind: 'all', id: 280, by: 'Shueisha',
    note: 'Free with no sign-up, in more than 100 languages. It is an event site, so it may close later.' },
  { name: 'VIZ', url: 'https://www.viz.com/manga-books/shonenjump/section/free-chapters', lang: 'English', kind: 'some', id: 132, by: 'VIZ Media',
    note: 'Free Shonen Jump and VIZ Manga chapters in supported countries.', find: t => `https://www.viz.com/search?search=${q(t)}&category=Manga` },
  { name: 'K MANGA', url: 'https://kmanga.kodansha.com/', lang: 'English', kind: 'some', id: 215, by: 'Kodansha',
    note: 'Latest chapters free on many series. Not offered in every country.' },
  { name: 'Manga UP!', url: 'https://global.manga-up.com/', lang: 'English', kind: 'some', id: 199, by: 'Square Enix',
    note: 'Free chapters from more than 100 Square Enix series.' },
  { name: 'WEBTOON', url: 'https://www.webtoons.com/en/', lang: 'English', kind: 'some', id: 43, by: 'WEBTOON',
    note: 'Many series are free to read; newest episodes may be early access.', find: t => `https://www.webtoons.com/en/search?keyword=${q(t)}` },
  { name: 'Tapas', url: 'https://tapas.io/', lang: 'English', kind: 'some', id: 75, by: 'Tapas',
    note: 'Free indie comics, and free opening episodes on premium series.', find: t => `https://tapas.io/search?q=${q(t)}` },
  { name: 'Comikey', url: 'https://comikey.com/', lang: 'English', kind: 'some', id: 157, by: 'Comikey',
    note: 'Licensed manga with free chapters on many series.' },
  { name: 'INKR', url: 'https://comics.inkr.com/', lang: 'English', kind: 'some', id: 159, by: 'INKR',
    note: 'Large licensed catalogue with some free chapters.' },
  { name: 'GlobalComix', url: 'https://globalcomix.com/', lang: 'English', kind: 'some', by: 'GlobalComix',
    note: 'Free and paid comics and manga from publishers and independent creators.' },
  { name: 'NamiComi', url: 'https://namicomi.com/en', lang: 'English', kind: 'some', by: 'NamiComi',
    note: 'Original comics published by their own creators.' },
  { name: 'Pepper&Carrot', url: 'https://www.peppercarrot.com/', lang: 'English', kind: 'all', by: 'David Revoy', here: true,
    note: 'Openly licensed fantasy comic. Every episode can be read inside Tsuzuki.' },
  { name: 'ComicFury', url: 'https://comicfury.com/', lang: 'English', kind: 'all', by: 'Independent creators',
    note: 'Free webcomics hosted by the people who draw them.' },
  { name: 'Hoopla', url: 'https://www.hoopladigital.com/', lang: 'English', kind: 'library', by: 'Public libraries',
    note: 'Borrow whole volumes free with a card from a participating library.' },
  { name: 'Libby', url: 'https://libbyapp.com/', lang: 'English', kind: 'library', by: 'Public libraries',
    note: 'Borrow whole volumes free with a card from a participating library.' },
  { name: 'Shonen Jump+', url: 'https://shonenjumpplus.com/', lang: 'Japanese', kind: 'some', id: 71, by: 'Shueisha',
    note: 'Popular original series, many free to read.', find: t => `https://shonenjumpplus.com/search?q=${q(t)}` },
  { name: 'Kadocomi', url: 'https://comic-walker.com/', lang: 'Japanese', kind: 'some', id: 58, by: 'Kadokawa', note: 'Free Kadokawa manga, formerly ComicWalker.' },
  { name: 'Magapoke', url: 'https://pocket.shonenmagazine.com/', lang: 'Japanese', kind: 'some', id: 72, by: 'Kodansha', note: 'Free Shonen Magazine chapters.' },
  { name: 'Comic Days', url: 'https://comic-days.com/', lang: 'Japanese', kind: 'some', id: 89, by: 'Kodansha', note: 'Free chapters from several Kodansha magazines.' },
  { name: 'Yanmaga Web', url: 'https://yanmaga.jp/', lang: 'Japanese', kind: 'some', id: 220, by: 'Kodansha', note: 'Young Magazine series, with free reading every day.' },
  { name: 'Sunday Webry', url: 'https://www.sunday-webry.com/', lang: 'Japanese', kind: 'some', id: 83, by: 'Shogakukan', note: 'Free Shonen Sunday chapters.' },
  { name: 'Tonari no Young Jump', url: 'https://tonarinoyj.jp/', lang: 'Japanese', kind: 'some', id: 87, by: 'Shueisha', note: 'Web series, including One-Punch Man.' },
  { name: 'Gangan Online', url: 'https://www.ganganonline.com/', lang: 'Japanese', kind: 'some', id: 171, by: 'Square Enix', note: 'Free Square Enix web chapters.' },
  { name: 'Kurage Bunch', url: 'https://kuragebunch.com/', lang: 'Japanese', kind: 'some', id: 110, by: 'Shinchosha', note: 'Free web manga chapters.' },
  { name: 'Web Action', url: 'https://comic-action.com/', lang: 'Japanese', kind: 'some', id: 111, by: 'Futabasha', note: 'Free web manga chapters.' },
  { name: 'Magcomi', url: 'https://magcomi.com/', lang: 'Japanese', kind: 'some', id: 161, by: 'Mag Garden', note: 'Free web manga chapters.' },
  { name: 'Comic FUZ', url: 'https://comic-fuz.com/', lang: 'Japanese', kind: 'some', id: 138, by: 'Houbunsha', note: 'Free chapters, with paid magazines.' },
  { name: 'Niconico Manga', url: 'https://manga.nicovideo.jp/', lang: 'Japanese', kind: 'some', id: 59, by: 'Dwango', note: 'Magazine series and creator uploads.' },
  { name: 'pixiv Comic', url: 'https://comic.pixiv.net/', lang: 'Japanese', kind: 'some', id: 60, by: 'pixiv', note: 'Free chapters from many publishers.' },
];
export const KINDS = { all: 'All free', some: 'Some free', library: 'Library card' };
export const isFree = link => SOURCES.some(s => s.name === link.site && s.lang === 'English');
export const siteNote = site => SOURCES.find(s => s.name === site)?.note || '';
