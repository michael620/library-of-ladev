/**
 * Number variants for default-mode (non-exact) search terms: `top 10` also finds `top ten`,
 * `top ten` also finds `top 10`, and `10th` <-> `tenth`.
 */

const UNITS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
  'nineteen',
];
const UNIT_ORDINALS = [
  null, 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
  'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth',
  'seventeenth', 'eighteenth', 'nineteenth',
];
const TENS = [null, null, 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TEN_ORDINALS = [
  null, null, 'twentieth', 'thirtieth', 'fortieth', 'fiftieth', 'sixtieth', 'seventieth',
  'eightieth', 'ninetieth',
];

// Ordinal words never turned into digits.
const AMBIGUOUS_WORDS = new Set(['second']);

const ordinalSuffix = (n) => {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
};

/** Word spellings of n (empty if not covered). */
function toWords(n, ordinal) {
  if (n < 20) return ordinal ? (n === 0 ? [] : [UNIT_ORDINALS[n]]) : [UNITS[n]];
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const unit = n % 10;
    if (unit === 0) return [ordinal ? TEN_ORDINALS[tens] : TENS[tens]];
    return [`${TENS[tens]} ${ordinal ? UNIT_ORDINALS[unit] : UNITS[unit]}`];
  }
  const big = n === 1000 ? 'thousand' : n % 100 === 0 && n < 1000 ? 'hundred' : null;
  if (!big) return [];
  const word = ordinal ? `${big}th` : big;
  const count = n === 1000 ? 1 : n / 100;
  if (count > 1) return [`${UNITS[count]} ${word}`];
  return ordinal ? [`one ${word}`] : [`one ${word}`, `a ${word}`]; // not `a hundredth` (1/100)
}

const COVERED = [];
for (let n = 0; n < 100; n++) COVERED.push(n);
for (let n = 100; n <= 1000; n += 100) COVERED.push(n);

// Word spelling (single-spaced) -> { digits, value }.
const WORDS = new Map();
for (const n of COVERED) {
  for (const ordinal of [false, true]) {
    for (const w of toWords(n, ordinal)) {
      if (AMBIGUOUS_WORDS.has(w)) continue;
      WORDS.set(w, { digits: ordinal ? `${n}${ordinalSuffix(n)}` : `${n}`, value: n });
    }
  }
}

// Word edges: not next to a letter, digit, apostrophe or wildcard. Digits additionally may not
// be part of `1.5`, `1,000` or `10:30`.
const B = "(?<![\\p{L}\\p{N}'’*?])";
const E = "(?![\\p{L}\\p{N}'’*?])";
const DIGIT_B = `${B}(?<!\\d[.,:])`;
const DIGIT_E = `${E}(?![.,:]\\d)`;

// Longest spellings first, so `twenty one` wins over `twenty`; words may be split by a hyphen.
const wordAlternation = [...WORDS.keys()]
  .sort((a, b) => b.length - a.length)
  .map((w) => w.replace(/ /g, '[\\s-]+'))
  .join('|');
const WORD_RE = new RegExp(`${B}(?:${wordAlternation})${E}`, 'giu');
const DIGIT_RE = new RegExp(`${DIGIT_B}(0|[1-9]\\d{0,3})(st|nd|rd|th)?${DIGIT_E}`, 'giu');

/** [match, replacements, value] for every number in the value. */
function numberMatches(value) {
  const found = [];
  for (const m of value.matchAll(WORD_RE)) {
    const entry = WORDS.get(m[0].toLowerCase().replace(/[\s-]+/g, ' '));
    found.push([m, [entry.digits], entry.value]);
  }
  for (const m of value.matchAll(DIGIT_RE)) {
    const n = Number(m[1]);
    const words = toWords(n, Boolean(m[2]));
    if (words.length) found.push([m, words, n]);
  }
  return found;
}

/** Rewrites one number at a time, so `top 10 in 2` yields `top ten in 2` and `top 10 in two`. */
function numberRewrites(value) {
  const found = numberMatches(value);
  const only = found.length === 1 && found[0][0][0].length === value.trim().length;
  if (only && found[0][2] < 10) return [];
  const out = [];
  for (const [m, replacements] of found) {
    for (const r of replacements) {
      out.push(value.slice(0, m.index) + r + value.slice(m.index + m[0].length));
    }
  }
  return out;
}

module.exports = { numberRewrites };
