// Runs before the page paints, so the chosen theme and ink never flash.
// Light is a woodblock print ("wood"), dark is a 90s anime evening ("dusk").
{
  const root = document.documentElement;
  const night = matchMedia('(prefers-color-scheme: dark)');
  globalThis.paintLook = () => {
    const theme = localStorage.getItem('theme') || 'auto';
    root.dataset.theme = theme;
    root.dataset.ink = localStorage.getItem('ink') || 'red';
    root.dataset.art = theme === 'dark' || (theme === 'auto' && night.matches) ? 'dusk' : 'wood';
  };
  night.addEventListener('change', paintLook);
  paintLook();
}
