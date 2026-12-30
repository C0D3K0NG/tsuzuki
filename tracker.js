// Runs on Crunchyroll. Reads the episode details the page publishes and the
// video position, and saves them to local extension storage.
(() => {
  const EVERY_MS = 5000;
  const MIN_SECONDS = 20;   // ignore accidental clicks
  const DONE_AT = 0.85;     // finished once the credits are near

  const findVideo = () =>
    [...document.querySelectorAll('video')].find(v => v.duration > 0 && isFinite(v.duration));

  if (window !== window.top) {
    const timer = setInterval(() => {
      const v = findVideo();
      if (!v || v.paused) return;
      try {
        chrome.runtime.sendMessage({ type: 'player', pos: v.currentTime, dur: v.duration }).catch(() => {});
      } catch { clearInterval(timer); } // extension was reloaded
    }, EVERY_MS);
    return;
  }

  const watchId = () => location.pathname.match(/\/watch\/([A-Z0-9]+)/i)?.[1] ?? null;

  const seconds = iso => {
    const m = /^PT(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?$/.exec(iso || '');
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  };

  function readEpisode(id) {
    const blocks = [];
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { blocks.push(JSON.parse(s.textContent)); } catch { /* skip bad block */ }
    }
    // The id check matters: the site changes the URL before the page data.
    const ep = blocks.flat().find(b => ['TVEpisode', 'Movie'].includes(b['@type']) &&
      String(b['@id'] || b.url).includes(`/watch/${id}`));
    if (!ep) return null;
    const video = blocks.flat().find(b => b['@type'] === 'VideoObject');
    const seriesUrl = ep.partOfSeries?.['@id'] || ep.url;
    return {
      id,
      title: video?.name || ep.name,
      number: ep.episodeNumber ?? null,
      season: ep.partOfSeason?.name || '',
      series: ep.partOfSeries?.name || ep.name,
      seriesId: seriesUrl.match(/\/series\/([A-Z0-9]+)/i)?.[1] || id,
      seriesUrl,
      thumb: [].concat(ep.thumbnailUrl || ep.image || [])[0] || '',
      url: ep.url || location.href,
      runtime: seconds(video?.duration),
    };
  }

  let current = null;   // episode id being tracked
  let last = null;      // last accepted position
  let stale = null;     // where the previous episode was when the URL changed

  async function onPosition(pos, dur) {
    const id = watchId();
    if (!id) { current = null; return; }
    if (id !== current) { stale = last; last = null; current = id; }

    // Autoplay: the old video can still be running under the new URL.
    if (stale) {
      if (Math.abs(dur - stale.dur) < 0.5 && pos >= stale.pos - 1) return;
      stale = null;
    }
    const ep = readEpisode(id);
    if (!ep) return;
    // Ads and previews don't match the published runtime.
    if (ep.runtime && Math.abs(dur - ep.runtime) > ep.runtime * 0.1) return;
    last = { pos, dur };
    if (pos < MIN_SECONDS) return;

    const key = `ep:${id}`;
    const old = (await chrome.storage.local.get(key))[key];
    const { runtime, ...info } = ep;
    await chrome.storage.local.set({ [key]: {
      ...info,
      pos: Math.round(pos),
      dur: Math.round(dur),
      done: Boolean(old?.done) || pos / dur >= DONE_AT,
      first: old?.first ?? Date.now(),
      updated: Date.now(),
    } });
  }

  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.type === 'player-relay') onPosition(msg.pos, msg.dur).catch(() => {});
  });

  const timer = setInterval(() => {
    if (!chrome.runtime?.id) return clearInterval(timer);
    const v = findVideo();
    if (v && !v.paused) onPosition(v.currentTime, v.duration).catch(() => {});
  }, EVERY_MS);
})();
