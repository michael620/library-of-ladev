/**
 * Compiles parsed search queries (see shared/searchQuery.js) into SQL fragments.
 *
 * Fragments are numbered from `startIndex` (default 12, after the fixed $1-$11
 * params of the templates in dbUtils.js), left to right.
 */

const {
  parseQuery,
  serializeQuery,
  serializeFilters,
  emptyFilters,
} = require('../../shared/searchQuery');
const { expandVariants } = require('./searchVariants');
const { contractionRewrites } = require('./searchContractions');
const { numberRewrites } = require('./searchNumbers');

const DEFAULT_START_INDEX = 12;

/** Shared counter so nested calls number their params left to right. */
function makeState(startIndex) {
  const state = {
    params: [],
    bind(value) {
      state.params.push(value);
      return `$${startIndex + state.params.length - 1}`;
    },
  };
  return state;
}

const isWordChar = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);

/**
 * Splits a default-mode term on its wildcards, keeping them: `[literal, wildcard, literal, ...]`.
 * `*` is always a wildcard. `?` is a wildcard only inside a word, i.e. when the run of `?`s it
 * belongs to is followed by a letter or digit (`go?d`, `?ood`); otherwise (`what?`, `why? because`)
 * it is punctuation and stays in the literal, so search_normalize drops it like any other
 * punctuation (a word boundary, not a character to match).
 */
function splitWildcards(value) {
  const chars = [...value];
  const pieces = [];
  let literal = '';
  chars.forEach((c, i) => {
    let wildcard = c === '*';
    if (c === '?') {
      let j = i + 1;
      while (chars[j] === '?') j++;
      wildcard = isWordChar(chars[j]);
    }
    if (wildcard) {
      pieces.push(literal, c);
      literal = '';
    } else {
      literal += c;
    }
  });
  pieces.push(literal);
  return pieces;
}

function ilikeLeaf(term, state) {
  if (term.exact) {
    // Same wildcard rule as the normalized search (splitWildcards); a `?` that isn't a wildcard
    // is a literal question mark here. Escape LIKE metacharacters in the literal pieces.
    const pattern = splitWildcards(term.value)
      .map((p, i) => (i % 2 ? (p === '*' ? '%' : '_') : p.replace(/[\\%_]/g, '\\$&')))
      .join('');
    return `subtitle.text ILIKE ${state.bind(`%${pattern}%`)}`;
  }
  // Contractions and numbers
  const variants = expandVariants(term.value, [contractionRewrites, numberRewrites]).map((v) =>
    normalizedLeaf(v, state)
  );
  return variants.length === 1 ? variants[0] : `(${variants.join(' OR ')})`;
}

/** A non-exact term value matched against `subtitle.text_normalized`. */
function normalizedLeaf(value, state) {
  // Split on wildcards, keeping them: each literal piece becomes its own normalized param.
  // search_normalize btrims each piece, so a space (or punctuation, which normalizes to a space)
  // next to a wildcard would be lost. Re-add it as a fixed ' ' literal (never a param).
  // Outer pattern edges are exempt: the whole value is normalized and trimmed anyway.
  // Each normalized piece is wrapped in NULLIF(..., ''): if the DB normalizes it to '' (e.g. a
  // C/POSIX ctype locale stripping non-ASCII letters) the pattern becomes NULL and matches
  // nothing, instead of collapsing to '%%' and matching every row.
  const pieces = splitWildcards(value); // even indexes: literals (maybe ''); odd: wildcards
  const parts = ["'%'"];
  let hasLiteral = false;
  pieces.forEach((piece, i) => {
    if (i % 2 === 1) {
      parts.push(piece === '*' ? "'%'" : "'_'");
      return;
    }
    if (piece === '') return;
    const afterWildcard = i > 0;
    const beforeWildcard = i < pieces.length - 1;
    const isBoundary = (ch) => !/[\p{L}\p{N}'’]/u.test(ch);
    if (!/[\p{L}\p{N}]/u.test(piece)) {
      // Normalizes to empty: contributes one space between wildcards, or nothing.
      if (afterWildcard && beforeWildcard && [...piece].some(isBoundary)) parts.push("' '");
      return;
    }
    if (afterWildcard && isBoundary(piece[0])) parts.push("' '");
    parts.push(`NULLIF(search_normalize(${state.bind(piece)}), '')`);
    hasLiteral = true;
    if (beforeWildcard && isBoundary(piece[piece.length - 1])) parts.push("' '");
  });
  // parseQuery rejects terms without searchable characters; guard against a bare-wildcard pattern.
  if (!hasLiteral) throw new Error('Search term has nothing to match');
  parts.push("'%'");
  return `subtitle.text_normalized LIKE (${parts.join(' || ')})`;
}

function tsqueryLeaf(term, state) {
  const fn = term.phrase ? 'phraseto_tsquery' : 'plainto_tsquery';
  return `${fn}('english', ${state.bind(term.value.replace(/[*?]/g, ''))})`;
}

function compileNode(node, state, leaf, ops) {
  switch (node.type) {
    case 'term':
      return leaf(node, state);
    case 'and':
    case 'or': {
      const parts = node.children.map((c) => compileNode(c, state, leaf, ops));
      return `(${parts.join(` ${ops[node.type]} `)})`;
    }
    case 'not':
      return `${ops.not}(${compileNode(node.child, state, leaf, ops)})`;
    default:
      throw new Error(`Unknown node type: ${node.type}`);
  }
}

/** Default mode: `{ sql, params }` predicate over a single subtitle row. */
function compileIlike(ast, startIndex = DEFAULT_START_INDEX) {
  const state = makeState(startIndex);
  const sql = compileNode(ast, state, ilikeLeaf, { and: 'AND', or: 'OR', not: 'NOT ' });
  return { sql, params: state.params };
}

/** FTS mode: `{ sql, params }` tsquery expression. */
function compileTsquery(ast, startIndex = DEFAULT_START_INDEX) {
  const state = makeState(startIndex);
  const sql = compileNode(ast, state, tsqueryLeaf, { and: '&&', or: '||', not: '!!' });
  return { sql, params: state.params };
}

// Legacy params are folded into the canonical query text, where `"` can't be represented
// inside a value, so it is dropped (tags are also trimmed).
const stripQuotes = (v) => (typeof v === 'string' ? v.replace(/"/g, '') : v);

function toList(value, clean) {
  const arr = Array.isArray(value) ? value : [value];
  return arr
    .filter((v) => typeof v === 'string')
    .map(clean)
    .filter((v) => v !== '');
}

const orNull = (v) => (typeof v === 'string' && v !== '' ? v : null);
const cleanTag = (v) => stripQuotes(v).trim();

/** The legacy filter params alone, cleaned as resolveQuery folds them in. */
function legacyFilters(inputs) {
  const { title, startDate, endDate, includeTags, excludeTags } = inputs || {};
  return {
    title: orNull(stripQuotes(title)),
    startDate: orNull(startDate),
    endDate: orNull(endDate),
    includeTags: [...new Set(toList(includeTags, cleanTag))],
    excludeTags: [...new Set(toList(excludeTags, cleanTag))],
  };
}

/**
 * `text` with the legacy filter params appended as query tokens, for when the text can't be
 * parsed: the filters stay visible (and in force) once the user fixes the text.
 */
function appendLegacyFilters(text, inputs) {
  const legacy = serializeFilters(legacyFilters(inputs));
  return [typeof text === 'string' ? text.trim() : '', legacy].filter(Boolean).join(' ');
}

/**
 * Parses `text` and folds the legacy filter params into the result.
 * Query tokens win for title/startDate/endDate; tags are unioned (query first) and deduped.
 * Never throws on bad queries: the message is returned in `error`.
 */
function resolveQuery(inputs) {
  const { text, isFullTextSearch } = inputs || {};
  const mode = isFullTextSearch ? 'fts' : 'ilike';
  const parsed = parseQuery(typeof text === 'string' ? text : '', { mode });
  const base = parsed.filters || emptyFilters();
  const legacy = legacyFilters(inputs);

  const union = (a, b) => [...new Set([...a, ...b])];
  const filters = {
    title: base.title ?? legacy.title,
    startDate: base.startDate ?? legacy.startDate,
    endDate: base.endDate ?? legacy.endDate,
    includeTags: union(base.includeTags, legacy.includeTags),
    excludeTags: union(base.excludeTags, legacy.excludeTags),
  };

  const ast = parsed.ast || null;
  return {
    ast,
    filters,
    hasText: !!ast,
    canonicalText: serializeQuery({ ast, filters }, { mode }),
    error: parsed.error || null,
  };
}

module.exports = { compileIlike, compileTsquery, resolveQuery, appendLegacyFilters };
