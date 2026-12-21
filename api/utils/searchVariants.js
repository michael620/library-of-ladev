/**
 * Alternative spellings for default-mode (non-exact) search terms, ORed together by
 * searchCompile.js: contractions (searchContractions.js) and numbers (searchNumbers.js).
 *
 * A rewriter takes a value and returns every value reachable by changing one spot in it.
 * Variants are collected breadth-first, so every single change is listed before combinations
 * of changes, and the list is capped at MAX_VARIANTS so a long query can't explode the SQL.
 */

const MAX_VARIANTS = 8;

// Apostrophes are dropped by search_normalize, so `don't` and `dont` are the same search.
const key = (v) => v.toLowerCase().replace(/['’]/g, '').replace(/[\s-]+/g, ' ');

function expandVariants(value, rewriters) {
  const seen = new Set([key(value)]);
  const variants = [value];
  for (let i = 0; i < variants.length && variants.length < MAX_VARIANTS; i++) {
    for (const rewrite of rewriters) {
      for (const v of rewrite(variants[i])) {
        if (variants.length >= MAX_VARIANTS) return variants;
        if (seen.has(key(v))) continue;
        seen.add(key(v));
        variants.push(v);
      }
    }
  }
  return variants;
}

module.exports = { expandVariants, MAX_VARIANTS };
