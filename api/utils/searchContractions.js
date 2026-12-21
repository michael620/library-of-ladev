/**
 * Contraction variants for default-mode (non-exact) search terms: `what is` also finds
 * `what's`, and `what's` also finds `what is`.
 *
 * Variants are raw text, compiled like the original term
 * (search_normalize then drops the apostrophe).
 */

const { expandVariants, MAX_VARIANTS } = require('./searchVariants');

const B = "(?<![\\p{L}\\p{N}'’])"; // word start
const E = "(?![\\p{L}\\p{N}'’])"; // word end
const APOS = "['’]";

// Apostrophe-less spellings that are ordinary words, so they are never expanded.
const BARE_WORDS = new Set(['its', 'hell', 'shell', 'were', 'whore', 'ill', 'well', 'cant', 'wont']);

/** The subjects of `alternatives` whose apostrophe-less contraction is not an ordinary word. */
const bareSubjects = (alternatives, suffix) =>
  alternatives.split('|').filter((w) => !BARE_WORDS.has(w + suffix)).join('|');

// [expanded words, contraction suffix] for "<word> <verb>" <-> "<word>'<suffix>".
const SUFFIX_RULES = [
  ['what|that|it|he|she|there|here|who|where|how', 'is', 's'],
  ['we|you|they|what|who', 'are', 're'],
  ['i|you|he|she|it|we|they|that|there|who', 'will', 'll'],
  ['i|you|we|they|would|could|should|might|must|who', 'have', 've'],
  ['i', 'am', 'm'],
];

// "<verb> not" <-> "<verb>n't".
const NOT_VERBS = 'is|are|was|were|do|does|did|has|have|had|could|would|should|must|need';

// Irregular negatives: every spelling in a group is a variant of the others.
const IRREGULAR = [
  ['will not', "won't"],
  ['can not', 'cannot', "can't"],
  ['shall not', "shan't"],
];

/** Each rule is a list of [pattern, replacement] rewrites applied to one occurrence at a time. */
function buildRewrites() {
  const rewrites = [];
  for (const [subjects, verb, suffix] of SUFFIX_RULES) {
    rewrites.push([`${B}(${subjects})\\s+${verb}${E}`, `$1'${suffix}`]);
    rewrites.push([`${B}(${subjects})${APOS}${suffix}${E}`, `$1 ${verb}`]);
    const bare = bareSubjects(subjects, suffix);
    if (bare) rewrites.push([`${B}(${bare})${suffix}${E}`, `$1 ${verb}`]);
  }
  rewrites.push([`${B}(${NOT_VERBS})\\s+not${E}`, "$1n't"]);
  rewrites.push([`${B}(${NOT_VERBS})n${APOS}?t${E}`, '$1 not']);
  for (const group of IRREGULAR) {
    for (const from of group) {
      // `shant` expands like `shan't`, but `cant`/`wont` are words, so they need the apostrophe.
      const apos = BARE_WORDS.has(from.replace(/'/g, '')) ? APOS : `${APOS}?`;
      const pattern = from.replace(/'/g, apos).replace(/ /g, '\\s+');
      for (const to of group) if (to !== from) rewrites.push([`${B}${pattern}${E}`, to]);
    }
  }
  return rewrites.map(([p, r]) => [new RegExp(p, 'giu'), r]);
}

const REWRITES = buildRewrites();

/** Rewrites one match at a time, so `it is not` yields both `it's not` and `it isn't`. */
function singleRewrites(value) {
  const out = [];
  for (const [regex, replacement] of REWRITES) {
    for (const m of value.matchAll(regex)) {
      const replaced = m[0].replace(new RegExp(regex.source, 'iu'), replacement);
      out.push(value.slice(0, m.index) + replaced + value.slice(m.index + m[0].length));
    }
  }
  return out;
}

/** The value plus its contraction variants (the value first), capped at MAX_VARIANTS. */
const contractionVariants = (value) => expandVariants(value, [singleRewrites]);

module.exports = { contractionVariants, contractionRewrites: singleRewrites, MAX_VARIANTS };
