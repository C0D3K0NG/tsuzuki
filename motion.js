// Small motion helpers. All of them do nothing when the system asks for
// reduced motion.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => calm.matches;

export function animate(el, frames, options) {
  return still() ? Promise.resolve() : el.animate(frames, options).finished.catch(() => {});
}

// Change the page inside a view transition, where the browser can.
export function morph(change, kind) {
  if (still() || document.hidden || !document.startViewTransition) return change();
  document.documentElement.dataset.move = kind;
  const t = document.startViewTransition(change);
  t.ready.catch(() => {});
  t.finished.catch(() => {});
}

// Let new cards arrive one after another.
export function deal(cards) {
  if (still()) return;
  cards.forEach((c, i) => c.animate(
    [{ opacity: 0, transform: 'translateY(18px) rotate(.6deg)' }, { opacity: 1, transform: 'none' }],
    { duration: 320, delay: Math.min(i, 11) * 35, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'backwards' }));
}

// A manga sound effect that bursts out of whatever was pressed.
export function sfx(el, text) {
  if (still()) return;
  const box = el.getBoundingClientRect();
  const mark = Object.assign(document.createElement('div'), { className: 'sfx', textContent: text, ariaHidden: 'true', lang: 'ja' });
  mark.style.left = `${Math.min(innerWidth - 60, Math.max(60, box.left + box.width / 2))}px`;
  mark.style.top = `${Math.max(60, box.top)}px`;
  mark.popover = 'manual'; // puts it above open dialogs
  document.body.append(mark);
  mark.showPopover();
  const tilt = Math.random() * 16 - 8;
  animate(mark, [
    { opacity: 0, transform: `translate(-50%,-50%) scale(.2) rotate(${tilt - 20}deg)` },
    { opacity: 1, transform: `translate(-50%,-70%) scale(1.15) rotate(${tilt}deg)`, offset: 0.25 },
    { opacity: 1, transform: `translate(-50%,-75%) scale(1) rotate(${tilt}deg)`, offset: 0.7 },
    { opacity: 0, transform: `translate(-50%,-110%) scale(.9) rotate(${tilt}deg)` },
  ], { duration: 750, easing: 'ease-out' }).then(() => mark.remove());
}
