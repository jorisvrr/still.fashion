// Six identity concepts for still., drawn as SVG geometry (no fonts).
// Every mark uses currentColor, so one drawing serves black-on-white and white-on-black.
// Strokes are kept as strokes while exploring; the chosen mark gets outlined for production.

const S = (w, caps = 'butt') => `fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="${caps}"`;
const F = 'fill="currentColor"';

// A geometric lowercase s: two stacked ellipse arcs meeting at the spine.
function sPath(cx, top, bottom, rx, w) {
  const cy1 = top + w / 2, cy2 = bottom - w / 2;            // centreline extremes
  const ry = (cy2 - cy1) / 4;
  const c1 = cy1 + ry, c2 = cy2 - ry, mid = (cy1 + cy2) / 2;
  const k = Math.cos(Math.PI / 6), h = Math.sin(Math.PI / 6);
  const f = (n) => +n.toFixed(2);
  return `M${f(cx + rx * k)} ${f(c1 - ry * h)} A${rx} ${f(ry)} 0 1 0 ${cx} ${f(mid)} A${rx} ${f(ry)} 0 1 1 ${f(cx - rx * k)} ${f(c2 + ry * h)}`;
}

export const concepts = [
  {
    id: 'grotesk',
    name: 'Grotesk',
    direction: 'Custom modernist lowercase wordmark',
    idea: 'A monoline grotesk drawn on one stroke and one x-height. Flat, horizontal cuts on every terminal; the t carries a short crossbar; the period is drawn a fraction heavier than the stroke so it holds its own at the end. The quiet default: it lets the product and the garments speak.',
    wordmark: { viewBox: '0 26 135 76', svg: `
      <path d="${sPath(17.5, 50, 100, 13, 9)}" ${S(9)}/>
      <path d="M52 36V100M43.5 54.5H61.5" ${S(9)}/>
      <path d="M76 50V100" ${S(9)}/><circle cx="76" cy="36.5" r="5.2" ${F}/>
      <path d="M94 28V100M112 28V100" ${S(9)}/>
      <circle cx="127.5" cy="94.6" r="5.5" ${F}/>` },
    symbol: { viewBox: '-11.6 45 60 60', svg: `<path d="${sPath(17.5, 50, 100, 13, 9)}" ${S(9)}/>` },
    symbolSmall: { viewBox: '-12 43 60 64', svg: `<path d="${sPath(17.5, 52, 98, 12.5, 11)}" ${S(11)}/>` },
    symbolKind: 'Letter-based: the s',
  },
  {
    id: 'masthead',
    name: 'Masthead',
    direction: 'Understated editorial wordmark',
    idea: 'Drawn like a magazine masthead: a hairline stroke, a small x-height and tall ascenders, set with generous space. The only weight in the mark is the full stop. It reads as an editor’s signature rather than a tech logo, and it scales up beautifully on large editorial surfaces.',
    wordmark: { viewBox: '0 4 128 100', svg: `
      <path d="${sPath(13, 62, 100, 11, 3.2)}" ${S(3.2)}/>
      <path d="M44 32V100M37.5 63.6H50.5" ${S(3.2)}/>
      <path d="M66 62V100" ${S(3.2)}/><circle cx="66" cy="49.5" r="2.4" ${F}/>
      <path d="M86 8V100M104 8V100" ${S(3.2)}/>
      <circle cx="121.5" cy="96.2" r="4.2" ${F}/>` },
    symbol: { viewBox: '-4 57 46 46', svg: `<path d="${sPath(13, 62, 100, 11, 3.2)}" ${S(3.2)}/><circle cx="32" cy="96.2" r="4.2" ${F}/>` },
    symbolSmall: { viewBox: '-6 55 50 50', svg: `<path d="${sPath(13, 63, 99, 10.5, 6.5)}" ${S(6.5)}/><circle cx="33" cy="94" r="6" ${F}/>` },
    symbolKind: 'Letter-based: s with its full stop',
  },
  {
    id: 'colonnade',
    name: 'Colonnade',
    direction: 'Geometric and architectural wordmark',
    idea: 'Built only from rectangles on a 10-unit grid, like an elevation drawing. The t, i and both l’s become a row of columns of rising height; the s is a squared, modular form; the period and the i’s dot are the same square. Precise and structural, with a hint of modernist architecture.',
    wordmark: { viewBox: '-2 22 148 82', svg: `
      <path ${F} d="M0 50h34v10H0zM24 50h10v16H24zM0 50h10v30H0zM0 70h34v10H0zM24 70h10v30H24zM0 90h34v10H0zM0 84h10v16H0z"/>
      <path ${F} d="M44 34h10v66H44zM38 50h24v10H38z"/>
      <path ${F} d="M72 50h10v50H72zM72 34h10v10H72z"/>
      <path ${F} d="M92 26h10v74H92zM112 26h10v74H112z"/>
      <path ${F} d="M132 90h10v10h-10z"/>` },
    symbol: { viewBox: '-15 43 64 64', svg: `<path ${F} d="M0 50h34v10H0zM24 50h10v16H24zM0 50h10v30H0zM0 70h34v10H0zM24 70h10v30H24zM0 90h34v10H0zM0 84h10v16H0z"/>` },
    symbolKind: 'Letter-based: the squared s',
  },
  {
    id: 'halves',
    name: 'Halves',
    direction: 'Abstract symbol derived from the letter s',
    idea: 'Two half-discs, one facing left and one facing right, meet at a single point. Together they read as an s; apart they are simply form and counter-form: the front and back of a garment, two halves of a turn. In the wordmark the s is drawn the same way, set against solid columns.',
    wordmark: { viewBox: '2 24 140 80', svg: `
      <path ${F} d="M18 50A12.5 12.5 0 0 0 18 75ZM18 75A12.5 12.5 0 0 1 18 100Z"/>
      <path ${F} d="M40 36h11v64H40zM35 50h22v10H35z"/>
      <path ${F} d="M66 50h11v50H66z"/><circle cx="71.5" cy="38.5" r="6" ${F}/>
      <path ${F} d="M88 28h11v72H88zM108 28h11v72H108z"/>
      <circle cx="133" cy="94" r="6" ${F}/>` },
    symbol: { viewBox: '-14 43 64 64', svg: `<path ${F} d="M18 50A12.5 12.5 0 0 0 18 75ZM18 75A12.5 12.5 0 0 1 18 100Z"/>` },
    symbolKind: 'Abstract: two half-discs',
  },
  {
    id: 'pause',
    name: 'Pause',
    direction: 'Symbol of stillness, drawn from the name',
    idea: 'The name already ends in two signs of stopping: “ll” is a pause, “.” is a full stop. The symbol lifts exactly those three marks out of the wordmark. It says still without illustrating anything, and it is not tied to fitting rooms or 3D. Rounded terminals keep it calm rather than technical.',
    wordmark: { viewBox: '0 26 130 78', svg: `
      <path d="${sPath(16.5, 50, 100, 12.5, 8)}" ${S(8, 'round')}/>
      <path d="M50 36V86A10 10 0 0 0 60 96M42 54H59" ${S(8, 'round')}/>
      <path d="M74 54V96" ${S(8, 'round')}/><circle cx="74" cy="38" r="5" ${F}/>
      <path d="M90 32V96M106 32V96" ${S(8, 'round')}/>
      <circle cx="121" cy="94.5" r="5.5" ${F}/>` },
    symbol: { viewBox: '0 0 100 100', svg: `<path d="M31.5 30V70M49.5 30V70" ${S(11, 'round')}/><circle cx="67" cy="68.5" r="7" ${F}/>` },
    symbolKind: 'Abstract: pause and full stop',
  },
  {
    id: 'stop',
    name: 'Full stop',
    direction: 'Typographic monogram with the period',
    idea: 'The i gives up its dot, and the dot becomes the full stop: stıll. The mark is about a moment of arrival, the point where movement comes to rest. The monogram is a heavy s with the period set tight against it, so the brand’s punctuation stays part of the symbol at any size. Risk to weigh: without its dot, the i can read as a third l.',
    wordmark: { viewBox: '-1 24 124 80', svg: `
      <path d="${sPath(15, 50, 100, 11.5, 11)}" ${S(11)}/>
      <path d="M45 38V100M37 55.5H56" ${S(11)}/>
      <path d="M66 50V100" ${S(11)}/>
      <path d="M82 28V100M98 28V100" ${S(11)}/>
      <circle cx="113.5" cy="93" r="7" ${F}/>` },
    symbol: { viewBox: '0 0 100 100', svg: `<path d="${sPath(42, 24, 76, 17, 13)}" ${S(13)}/><circle cx="75" cy="70" r="7" ${F}/>` },
    symbolKind: 'Letter-based monogram: s.',
  },
];

export function svg({ viewBox, svg: inner }, attrs = '') {
  return `<svg viewBox="${viewBox}" ${attrs} xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
}
