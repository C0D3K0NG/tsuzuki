// Runs before the page paints, so the chosen look never flashes.
// Light and dark mode have their own looks, and each remembers its last one.
{
  const root = document.documentElement;
  const night = matchMedia('(prefers-color-scheme: dark)');
  // Page colour of each style, which custom inks are checked against.
  const PAPER = { wood: '#f3e7cb', manga: '#ffffff', riso: '#f4edde', sumi: '#ece8df', pop: '#fff9ef', shojo: '#fff6f8', dusk: '#291f4c', pixel: '#1b2766' };
  const LOOKS = { light: ['wood', 'manga', 'riso', 'sumi', 'pop', 'shojo'], dark: ['dusk', 'pixel'] };
  const get = (key, fallback, allowed) => {
    const value = localStorage.getItem(key);
    return allowed.includes(value) ? value : fallback;
  };

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const light = c => c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  // Darken or lighten a colour just enough to stay readable on the page.
  function readable(hex, paper, toward) {
    let c = rgb(hex);
    for (let i = 0; i < 40 && contrast(c, rgb(paper)) < 4.6; i++) c = c.map(v => v + (toward - v) * .08);
    return `rgb(${c.map(Math.round).join(' ')})`;
  }

  globalThis.paintLook = () => {
    const theme = get('theme', 'auto', ['auto', 'light', 'dark']);
    const slot = theme === 'auto' ? (night.matches ? 'dark' : 'light') : theme;
    const art = get(`art-${slot}`, LOOKS[slot][0], LOOKS[slot]);
    const custom = localStorage.getItem('custom');
    const mine = /^#[0-9a-f]{6}$/i.test(custom) ? custom : '#0f7f8c';
    Object.assign(root.dataset, {
      theme, slot, art,
      ink: get('ink', 'own', ['own', 'red', 'blue', 'green', 'violet', 'orange', 'custom']),
      banner: get('banner', 'moving', ['moving', 'still', 'hidden']),
      type: get('type', 'style', ['style', 'plain']),
    });
    // The reader is always dark, so a custom ink needs both versions.
    const dark = slot === 'dark';
    root.style.setProperty('--mine', `light-dark(${readable(mine, dark ? '#f3e7cb' : PAPER[art], 0)}, ${readable(mine, dark ? PAPER[art] : '#291f4c', 255)})`);
    root.style.setProperty('--picked', mine);
  };
  night.addEventListener('change', () => paintLook());
  paintLook();
}
