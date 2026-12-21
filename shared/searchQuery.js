/**
 * Structured search query parser and serializer.
 *
 * Shared by the server (Node) and the client bundle, so it is plain CommonJS
 * with no dependencies. Date math uses UTC `Date` arithmetic (no dayjs).
 *
 * Syntax summary:
 *   - bare words form one phrase in 'ilike' mode, and are ANDed in 'fts' mode
 *   - "quoted text": in 'ilike' mode the exact raw text (punctuation included); in 'fts'
 *     mode a phrase
 *   - AND / OR / NOT (uppercase), -word, ( groups )
 *   - lowercase `or` is an operator in 'fts' mode only
 *   - text:x is a text field; title:, tag:, date: are filters that
 *     are only valid as top-level AND terms
 *   - unknown `foo:bar` is literal text
 */

const MAX_QUERY_LENGTH = 500; // for the text part; filter tokens don't count
const MAX_TOTAL_LENGTH = 4 * MAX_QUERY_LENGTH; // hard cap on the whole query, filters included
const MAX_TERMS = 20;
const FILTER_FIELDS = ['title', 'tag', 'date'];
const TEXT_FIELDS = ['text'];
const KNOWN_FIELDS = [...TEXT_FIELDS, ...FILTER_FIELDS];

const OPERATOR_WORDS = new Set(['AND', 'OR', 'NOT']);
const FIELD_PREFIX_SOURCE = `(${KNOWN_FIELDS.join('|')}):`;
const FIELD_PREFIX_AT = new RegExp(FIELD_PREFIX_SOURCE, 'iy');
const FIELD_PREFIX_START = new RegExp(`^${FIELD_PREFIX_SOURCE}`, 'i');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class QueryError extends Error {}

function emptyFilters() {
  return { title: null, includeTags: [], excludeTags: [], startDate: null, endDate: null };
}

/** JS mirror of the SQL `search_normalize`, used only to validate that a term can match something. */
function hasSearchableChars(str) {
  return /[\p{L}\p{N}]/u.test(String(str));
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

// In 'fts' mode a bare word right after one of these is an explicit operand, so it is kept
// even if it has nothing searchable (and then rejected by validateTerms).
const KEEP_NOISE_AFTER = new Set(['MINUS_PREFIX', 'NOT', 'FIELD']);

/**
 * Splits a query into tokens. In 'fts' mode a bare word made only of punctuation (`-`, `...`)
 * becomes a NOISE token, which the parser ignores, unless it directly follows `-`, NOT or a
 * field prefix: that is an explicit operand (`NOT ?`), which stays a WORD and is rejected by
 * validateTerms.
 */
function tokenize(str, opts) {
  const fts = !!opts && opts.mode === 'fts';
  const s = typeof str === 'string' ? str : '';
  const n = s.length;
  const tokens = [];
  let i = 0;

  const isSpace = (c) => /\s/.test(c);
  const isParen = (c) => c === '(' || c === ')';
  const push = (type, value, start, end, extra) =>
    tokens.push({ type, value, start, end, ...extra });

  const readQuoted = () => {
    const start = i;
    const close = s.indexOf('"', i + 1);
    const closed = close !== -1;
    const end = closed ? close : n;
    push('QUOTED', s.slice(i + 1, end), start, closed ? end + 1 : n, { closed });
    i = closed ? end + 1 : n;
  };

  const readWord = () => {
    const start = i;
    while (i < n && !isSpace(s[i]) && !isParen(s[i])) i++;
    return { value: s.slice(start, i), start, end: i };
  };

  while (i < n) {
    const c = s[i];
    if (isSpace(c)) {
      i++;
    } else if (c === '(') {
      push('LPAREN', '(', i, i + 1);
      i++;
    } else if (c === ')') {
      push('RPAREN', ')', i, i + 1);
      i++;
    } else if (c === '"') {
      readQuoted();
    } else if (
      c === '-' &&
      i + 1 < n &&
      !isSpace(s[i + 1]) &&
      s[i + 1] !== ')' &&
      s[i + 1] !== '-'
    ) {
      push('MINUS_PREFIX', '-', i, i + 1);
      i++;
    } else {
      FIELD_PREFIX_AT.lastIndex = i;
      const m = FIELD_PREFIX_AT.exec(s);
      if (m) {
        push('FIELD', m[1].toLowerCase(), i, i + m[0].length);
        i += m[0].length;
        // A value attached to the colon is read raw, so operator words are fine as values.
        // With whitespace after the colon, the value is tokenized normally.
        if (i < n && s[i] === '"') readQuoted();
        else if (i < n && !isSpace(s[i]) && !isParen(s[i])) {
          const w = readWord();
          push('WORD', w.value, w.start, w.end);
        }
      } else {
        const w = readWord();
        const prev = tokens[tokens.length - 1];
        if (OPERATOR_WORDS.has(w.value)) push(w.value, w.value, w.start, w.end);
        else if (fts && w.value === 'or') push('OR', w.value, w.start, w.end);
        else if (
          fts &&
          !hasSearchableChars(w.value.replace(/[*?]/g, '')) &&
          !(prev && KEEP_NOISE_AFTER.has(prev.type))
        )
          push('NOISE', w.value, w.start, w.end);
        else push('WORD', w.value, w.start, w.end);
      }
    }
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Dates (UTC arithmetic only)
// ---------------------------------------------------------------------------

function parseIsoDate(value) {
  if (!DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return null;
  return date;
}

function addDays(value, days) {
  const date = parseIsoDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  const out = date.toISOString().slice(0, 10);
  if (!DATE_RE.test(out)) throw new QueryError(`Invalid date filter: "${value}" is out of range`);
  return out;
}

function checkDate(value, raw) {
  if (!parseIsoDate(value))
    throw new QueryError(`Invalid date "${value}" in date:${raw} (expected YYYY-MM-DD)`);
  return value;
}

/** Returns [start, end] (either may be null) for the value of a `date:` filter. */
function parseDateValue(raw) {
  const D = '(\\d{4}-\\d{2}-\\d{2})';
  let m = new RegExp(`^(>=|<=|>|<)${D}$`).exec(raw);
  if (m) {
    const day = checkDate(m[2], raw);
    switch (m[1]) {
      case '>=':
        return [day, null];
      case '<=':
        return [null, day];
      case '>':
        return [addDays(day, 1), null];
      default:
        return [null, addDays(day, -1)];
    }
  }
  m = new RegExp(`^${D}?\\.{2,3}${D}?$`).exec(raw);
  if (m) {
    if (!m[1] && !m[2])
      throw new QueryError(`Invalid date range in date:${raw} (expected a start or an end date)`);
    return [m[1] ? checkDate(m[1], raw) : null, m[2] ? checkDate(m[2], raw) : null];
  }
  if (DATE_RE.test(raw)) {
    const day = checkDate(raw, raw);
    return [day, day];
  }
  throw new QueryError(
    `Invalid date "${raw}" in date: filter (expected YYYY-MM-DD, A..B, A.., ..B, >=A, <=A, >A or <A)`
  );
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

const UNARY_START = new Set(['WORD', 'QUOTED', 'LPAREN', 'FIELD', 'NOT', 'MINUS_PREFIX']);

function describeToken(tok) {
  if (!tok) return 'end of query';
  return tok.type === 'WORD' || tok.type === 'QUOTED' ? `"${tok.value}"` : tok.value || tok.type;
}

function makeTerm(value, phrase, exact) {
  return { type: 'term', value, phrase, exact: !!exact };
}

function parseTree(str, mode) {
  const tokens = tokenize(str, { mode }).filter((t) => t.type !== 'NOISE');
  // Only possible in 'fts' mode, where punctuation-only words are NOISE.
  if (!tokens.length) throw new QueryError(`Nothing to search for in "${str.trim()}"`);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function negate(child) {
    if (child.type === 'filter') {
      if (child.field !== 'tag') throw new QueryError(`"${child.field}:" can't be negated`);
      return { ...child, negated: !child.negated };
    }
    return { type: 'not', child };
  }

  function parseField(tok) {
    const name = tok.value;
    const valueTok = peek();
    if (!valueTok || (valueTok.type !== 'WORD' && valueTok.type !== 'QUOTED')) {
      throw new QueryError(`"${name}:" needs a value`);
    }
    next();
    if (name === 'text') {
      const quoted = valueTok.type === 'QUOTED';
      return makeTerm(valueTok.value, quoted, quoted && mode === 'ilike');
    }
    return { type: 'filter', field: name, value: valueTok.value, negated: false };
  }

  function parsePrimary() {
    const tok = next();
    if (!tok) throw new QueryError('Unexpected end of query');
    switch (tok.type) {
      case 'LPAREN': {
        if (peek() && peek().type === 'RPAREN') throw new QueryError('Empty parentheses');
        const inner = parseOr();
        if (!peek() || peek().type !== 'RPAREN') throw new QueryError('Missing closing ")"');
        next();
        return { type: 'group', child: inner };
      }
      case 'WORD': {
        if (mode !== 'ilike') return makeTerm(tok.value, false, false);
        const words = [tok.value];
        while (peek() && peek().type === 'WORD') words.push(next().value);
        return makeTerm(words.join(' '), words.length > 1, false);
      }
      case 'QUOTED':
        // ilike: quotes match the exact raw text. fts can't see punctuation: just a phrase.
        return makeTerm(tok.value, true, mode === 'ilike');
      case 'FIELD':
        return parseField(tok);
      default:
        throw new QueryError(`Unexpected ${describeToken(tok)}`);
    }
  }

  function parseUnary() {
    const tok = peek();
    if (tok && tok.type === 'NOT') {
      next();
      return negate(parseUnary());
    }
    if (tok && tok.type === 'MINUS_PREFIX') {
      next();
      const after = peek();
      if (!after || !['WORD', 'QUOTED', 'FIELD'].includes(after.type)) {
        throw new QueryError(
          '"-" can only negate a single word, phrase or tag (use NOT for groups)'
        );
      }
      // Like NOT: in ilike mode `-one two` negates the whole bare-word phrase.
      return negate(parsePrimary());
    }
    return parsePrimary();
  }

  function parseAnd() {
    const children = [parseUnary()];
    for (;;) {
      const tok = peek();
      if (!tok) break;
      if (tok.type === 'AND') next();
      else if (!UNARY_START.has(tok.type)) break;
      children.push(parseUnary());
    }
    return children.length === 1 ? children[0] : { type: 'and', children };
  }

  function parseOr() {
    const children = [parseAnd()];
    while (peek() && peek().type === 'OR') {
      next();
      children.push(parseAnd());
    }
    return children.length === 1 ? children[0] : { type: 'or', children };
  }

  const root = parseOr();
  if (pos < tokens.length) {
    const tok = peek();
    throw new QueryError(
      tok.type === 'RPAREN' ? 'Unmatched ")"' : `Unexpected ${describeToken(tok)}`
    );
  }
  return root;
}

function findFilter(node) {
  if (node.type === 'filter') return node;
  if (node.type === 'and' || node.type === 'or') {
    for (const c of node.children) {
      const f = findFilter(c);
      if (f) return f;
    }
    return null;
  }
  if (node.type === 'not' || node.type === 'group') return findFilter(node.child);
  return null;
}

function stripGroups(node) {
  switch (node.type) {
    case 'group':
      return stripGroups(node.child);
    case 'and':
    case 'or':
      return { type: node.type, children: node.children.map(stripGroups) };
    case 'not':
      return { type: 'not', child: stripGroups(node.child) };
    default:
      return node;
  }
}

function forEachTerm(node, fn) {
  if (node.type === 'term') fn(node);
  else if (node.type === 'and' || node.type === 'or')
    node.children.forEach((c) => forEachTerm(c, fn));
  else if (node.type === 'not') forEachTerm(node.child, fn);
}

/** Lifts top-level filter terms out of the tree; any filter elsewhere is an error. */
function extractFilters(root) {
  const filters = emptyFilters();
  const top = root.type === 'and' ? root.children : [root];
  const rest = [];

  for (const node of top) {
    if (node.type !== 'filter') {
      const nested = findFilter(node);
      if (nested) {
        throw new QueryError(
          `"${nested.field}:" can't be combined with OR or placed inside parentheses`
        );
      }
      rest.push(node);
      continue;
    }
    if (!node.value) throw new QueryError(`"${node.field}:" needs a value`);
    if (node.field === 'title') {
      if (filters.title !== null) throw new QueryError('"title:" can only be used once');
      filters.title = node.value;
    } else if (node.field === 'tag') {
      const list = node.negated ? filters.excludeTags : filters.includeTags;
      if (!list.includes(node.value)) list.push(node.value);
    } else {
      const [start, end] = parseDateValue(node.value);
      if (start && (!filters.startDate || start > filters.startDate)) filters.startDate = start;
      if (end && (!filters.endDate || end < filters.endDate)) filters.endDate = end;
      if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
        throw new QueryError('Invalid date range: the start date is after the end date');
      }
    }
  }

  let ast = null;
  if (rest.length === 1) ast = rest[0];
  else if (rest.length > 1) ast = { type: 'and', children: rest };
  return { ast: ast && stripGroups(ast), filters };
}

function validateTerms(ast) {
  if (!ast) return;
  let count = 0;
  forEachTerm(ast, (term) => {
    count++;
    const stripped = term.value.replace(/[*?]/g, '');
    // An exact (quoted) term matches raw text, so punctuation alone is a legitimate search.
    const ok = term.exact ? /\S/.test(stripped) : hasSearchableChars(stripped);
    if (!ok) throw new QueryError(`Nothing to search for in "${term.value}"`);
  });
  if (count > MAX_TERMS) throw new QueryError(`Too many terms (max ${MAX_TERMS})`);
}

/**
 * Length of the query without its filter tokens (`title:`, `tag:`, `-tag:`, `date:` and their
 * values), with whitespace runs collapsed, so a long tag selection doesn't count as search text.
 */
function textPartLength(input, mode) {
  const tokens = tokenize(input, { mode });
  let text = '';
  let from = 0;
  tokens.forEach((tok, i) => {
    if (tok.type !== 'FIELD' || !FILTER_FIELDS.includes(tok.value)) return;
    const prev = tokens[i - 1];
    const val = tokens[i + 1];
    const start =
      prev && prev.type === 'MINUS_PREFIX' && prev.end === tok.start ? prev.start : tok.start;
    const end = val && (val.type === 'WORD' || val.type === 'QUOTED') ? val.end : tok.end;
    if (start < from) return;
    text += `${input.slice(from, start)} `;
    from = end;
  });
  text += input.slice(from);
  return text.replace(/\s+/g, ' ').trim().length;
}

function parseQuery(str, opts) {
  const mode = opts && opts.mode === 'fts' ? 'fts' : 'ilike';
  const input = typeof str === 'string' ? str : '';
  const fail = (error) => ({ ast: null, filters: emptyFilters(), error });

  if (input.length > MAX_TOTAL_LENGTH)
    return fail(`Query is too long (max ${MAX_TOTAL_LENGTH} characters including filters)`);
  if (!input.trim()) return { ast: null, filters: emptyFilters(), error: null };
  if (textPartLength(input, mode) > MAX_QUERY_LENGTH)
    return fail(`Query is too long (max ${MAX_QUERY_LENGTH} characters of search text)`);

  try {
    const { ast, filters } = extractFilters(parseTree(input, mode));
    validateTerms(ast);
    return { ast, filters, error: null };
  } catch (e) {
    if (e instanceof QueryError) return fail(e.message);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

function wordsOf(value) {
  return value.split(/\s+/).filter(Boolean);
}

/** True if a term value must be quoted to re-parse to the same term in the given mode. */
function needsQuotes(term, mode) {
  const { value, phrase } = term;
  const hasSpace = /\s/.test(value);
  if (!value || phrase !== hasSpace) return true;
  if (mode === 'fts' && hasSpace) return true;
  if (/[()]/.test(value)) return true;
  const words = wordsOf(value);
  if (words.join(' ') !== value) return true;
  return words.some(
    (w) =>
      OPERATOR_WORDS.has(w) ||
      (mode === 'fts' && w === 'or') ||
      (w.length > 1 && w[0] === '-') ||
      FIELD_PREFIX_START.test(w)
  );
}

/** A term that is written without quotes or field prefix (it can merge with neighbouring bare words). */
function isBare(node, mode) {
  return node.type === 'term' && !node.exact && !needsQuotes(node, mode);
}

function needsFieldQuotes(term) {
  return !term.value || term.phrase || /[\s()]/.test(term.value) || term.value[0] === '"';
}

function serializeTerm(term, mode) {
  if (term.exact) return `"${term.value}"`;
  if (!needsQuotes(term, mode)) return term.value;
  // In ilike mode quotes would make the term exact; `text:` keeps it a normalized term.
  if (mode === 'ilike' && !needsFieldQuotes(term)) return `text:${term.value}`;
  return `"${term.value}"`;
}

function serializeNode(node, opts) {
  const mode = opts && opts.mode === 'fts' ? 'fts' : 'ilike';

  const ser = (n) => {
    switch (n.type) {
      case 'term':
        return serializeTerm(n, mode);
      case 'not': {
        const inner = ser(n.child);
        return n.child.type === 'and' || n.child.type === 'or' ? `NOT (${inner})` : `NOT ${inner}`;
      }
      case 'or':
        return n.children.map((c) => (c.type === 'or' ? `(${ser(c)})` : ser(c))).join(' OR ');
      case 'and': {
        const endsBare = (c) => (c.type === 'not' ? endsBare(c.child) : isBare(c, mode));
        let out = '';
        n.children.forEach((c, idx) => {
          const part = c.type === 'and' || c.type === 'or' ? `(${ser(c)})` : ser(c);
          if (idx > 0) {
            // In ilike mode adjacent bare words would merge into one phrase, so keep AND explicit.
            const explicit = mode === 'ilike' && endsBare(n.children[idx - 1]) && isBare(c, mode);
            out += explicit ? ' AND ' : ' ';
          }
          out += part;
        });
        return out;
      }
      default:
        throw new Error(`Unknown node type: ${n.type}`);
    }
  };

  return ser(node);
}

function quoteFilterValue(value) {
  return !value || /[\s()]/.test(value) || value[0] === '"' ? `"${value}"` : value;
}

function serializeFilters(filters) {
  const f = { ...emptyFilters(), ...filters };
  const parts = [];
  if (f.title) parts.push(`title:${quoteFilterValue(f.title)}`);
  for (const tag of f.includeTags) parts.push(`tag:${quoteFilterValue(tag)}`);
  for (const tag of f.excludeTags) parts.push(`-tag:${quoteFilterValue(tag)}`);
  if (f.startDate || f.endDate) parts.push(`date:${f.startDate || ''}..${f.endDate || ''}`);
  return parts.join(' ');
}

function serializeQuery({ ast, filters }, opts) {
  const text = ast ? serializeNode(ast, opts) : '';
  return [text, serializeFilters(filters || emptyFilters())].filter(Boolean).join(' ').trim();
}

module.exports = {
  MAX_QUERY_LENGTH,
  MAX_TOTAL_LENGTH,
  MAX_TERMS,
  FILTER_FIELDS,
  tokenize,
  parseQuery,
  serializeNode,
  serializeFilters,
  serializeQuery,
  emptyFilters,
  hasSearchableChars,
};
