# Tsuzuki

A Chrome extension that records what you watch on Crunchyroll and gives you one place to find and read manga.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. Click the Tsuzuki icon to open your library.

## Looks

**Look** in the top bar has six light looks (Woodblock wave, Manga page, Riso print, Ink and seal, Sticker pop, Shojo bloom) and two dark ones (90s anime dusk, Pixel RPG). Picking one switches to its mode, and each mode remembers its last look. Something drifts behind every page, different in each style. You can also change the ink colour, the lettering, and whether the banner and page move. The reader stays plain so the pages stand out.

Each style is one block of variables at the top of `library.css`, its artwork is in `library.html`, and the fonts in `fonts/` are bundled under the SIL Open Font License.

## Add a manga site

Double-click `Add manga site.cmd` (Windows, needs Python). Fill in the form and it updates `sites.json`, commits it, and optionally pushes to GitHub. Tsuzuki shows the new site when you switch back to it.

## What it does

- **Anime:** saves each episode you play, where you stopped and your total hours. An episode counts as finished at 85%.
- **Discover:** browse or search manga by free site, genre and rating (details from AniList), with links to official editions.
- **Free sites:** a directory of official places to read free, in `sites.json`. Pirate and scan sites are deliberately left out.
- **Reading list:** track chapters as Reading, Planned or Finished.
- **Reader:** opens your CBZ, ZIP and image folders with one-page, two-page and long-strip layouts, zoom, bookmarks, a page grid and auto-scroll.
- **MyAnimeList:** adds finished episodes and chapters to your list, and imports your manga list. It only moves progress forward. Setup steps are behind the MyAnimeList button; if you move this folder, Chrome gives the extension a new redirect URL to register.
- **Look:** light or dark theme and five ink colours. Animations follow the system's reduced-motion setting.
- **Pepper&Carrot:** the full comic by David Revoy (CC BY 4.0), readable inside the extension.

Your history and files stay in the browser. Manga searches are sent to AniList, progress goes to MyAnimeList only if you connect it, and Pepper&Carrot pages load from peppercarrot.com. **Back up** exports your anime history, reading list and Pepper&Carrot progress, not your manga files or your place in them.

Not affiliated with Crunchyroll or AniList.
