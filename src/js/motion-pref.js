// One motion setting for the whole site. Default follows the OS
// (prefers-reduced-motion); the visitor's own choice is remembered.

const KEY = 'wardrobe-motion';
const media = window.matchMedia('(prefers-reduced-motion: reduce)');

export function motionEnabled() {
  let stored = null;
  try { stored = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  return stored ? stored === 'on' : !media.matches;
}

export function setMotionEnabled(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* storage blocked */ }
  document.documentElement.classList.toggle('motion-off', !on);
  document.documentElement.classList.toggle('motion-on', on);
  window.dispatchEvent(new CustomEvent('wardrobe:motion', { detail: { on } }));
}

export function onMotionChange(fn) {
  window.addEventListener('wardrobe:motion', (e) => fn(e.detail.on));
  media.addEventListener?.('change', () => {
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch { /* storage blocked */ }
    if (!stored) {
      document.documentElement.classList.toggle('motion-off', media.matches);
      document.documentElement.classList.toggle('motion-on', !media.matches);
      fn(!media.matches);
    }
  });
}
