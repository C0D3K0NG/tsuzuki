// Runs before the page paints, so the chosen theme and ink never flash.
{
  const root = document.documentElement;
  const get = (key, fallback) => localStorage.getItem(key) || fallback;
  root.dataset.theme = get('theme', 'auto');
  root.dataset.ink = get('ink', 'red');
}
