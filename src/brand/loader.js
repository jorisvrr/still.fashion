// Branded loading indicator: the still. s makes a half turn, then holds still.
// The s is symmetric under a half turn, so every cycle lands on the same mark.
// With reduced motion it does not turn: the two halves fade in turn instead.

export const LOADER_SVG =
  '<svg class="still-loader" viewBox="0 0 50 100" aria-hidden="true" focusable="false">' +
  '<path class="half-a" d="M25 0A25 25 0 0 0 25 50Z"/>' +
  '<path class="half-b" d="M25 50A25 25 0 0 1 25 100Z"/>' +
  '</svg>';

/** Puts the loader and a label into a status element (its text stays the label). */
export function showLoading(el, label) {
  if (!el.querySelector('.still-loader')) {
    el.innerHTML = `${LOADER_SVG}<span class="status-label"></span>`;
  }
  el.querySelector('.status-label').textContent = label;
  el.classList.add('is-loading');
}

/** Plain text (or nothing), without the loader. */
export function showText(el, text) {
  el.classList.remove('is-loading');
  el.textContent = text;
}
