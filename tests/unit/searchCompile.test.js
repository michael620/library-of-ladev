const test = require('node:test');
const assert = require('node:assert/strict');
const { parseQuery } = require('../../shared/searchQuery');
const {
  compileIlike,
  compileTsquery,
  resolveQuery,
  appendLegacyFilters,
} = require('../../api/utils/searchCompile');

const q = (s, mode) => parseQuery(s, { mode }).ast;

test('compileIlike phrase with wildcards', () => {
  assert.deepEqual(compileIlike(q('good ni*t')), {
    sql: "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%' || NULLIF(search_normalize($13), '') || '%')",
    params: ['good ni', 't'],
  });
});

test('compileIlike boolean structure and numbering', () => {
  const r = compileIlike(q('(a OR b) NOT c'), 12);
  assert.equal(
    r.sql,
    "((subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%') OR subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($13), '') || '%')) AND NOT (subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($14), '') || '%')))"
  );
  assert.deepEqual(r.params, ['a', 'b', 'c']);
});

test('compileIlike negation-only query', () => {
  assert.equal(
    compileIlike(q('NOT bye')).sql,
    "NOT (subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%'))"
  );
});

test('compileIlike quoted (exact) text escapes LIKE metacharacters', () => {
  assert.deepEqual(compileIlike(q('"100% a_b\\ wh?"')), {
    sql: 'subtitle.text ILIKE $12',
    params: ['%100\\% a\\_b\\\\ wh?%'],
  });
});

test('compileIlike maps ? to _ and honours startIndex', () => {
  assert.deepEqual(compileIlike(q('go?d'), 20), {
    sql: "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($20), '') || '_' || NULLIF(search_normalize($21), '') || '%')",
    params: ['go', 'd'],
  });
});

test('compileIlike skips empty pieces from leading and trailing wildcards', () => {
  assert.deepEqual(compileIlike(q('*night*')), {
    sql: "subtitle.text_normalized LIKE ('%' || '%' || NULLIF(search_normalize($12), '') || '%' || '%')",
    params: ['night'],
  });
});

test('compileIlike quoted (exact) mixed with normal terms numbers left to right', () => {
  const r = compileIlike(q('a OR "B?" '));
  assert.equal(
    r.sql,
    "(subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%') OR subtitle.text ILIKE $13)"
  );
  assert.deepEqual(r.params, ['a', '%B?%']);
});

test('compileTsquery', () => {
  assert.deepEqual(compileTsquery(q('"good night" OR -bye', 'fts')), {
    sql: "(phraseto_tsquery('english', $12) || !!(plainto_tsquery('english', $13)))",
    params: ['good night', 'bye'],
  });
});

test('compileTsquery strips wildcards, ANDs, and honours startIndex', () => {
  assert.deepEqual(compileTsquery(q('goo* night', 'fts'), 3), {
    sql: "(plainto_tsquery('english', $3) && plainto_tsquery('english', $4))",
    params: ['goo', 'night'],
  });
});

test('resolveQuery merges legacy params', () => {
  const r = resolveQuery({
    text: 'rock tag:a',
    includeTags: ['b', 'a'],
    title: 'old',
    startDate: '2026-01-01',
  });
  assert.deepEqual(r.filters.includeTags, ['a', 'b']);
  assert.equal(r.filters.title, 'old');
  assert.equal(r.canonicalText, 'rock title:old tag:a tag:b date:>=2026-01-01');
  assert.equal(r.hasText, true);
  assert.equal(r.error, null);
});

test('resolveQuery query tokens win for scalar filters', () => {
  const r = resolveQuery({
    text: 'title:new date:2026-02-01..2026-02-02',
    title: 'old',
    startDate: '2020-01-01',
    endDate: '2020-02-02',
  });
  assert.equal(r.filters.title, 'new');
  assert.equal(r.filters.startDate, '2026-02-01');
  assert.equal(r.filters.endDate, '2026-02-02');
});

test('resolveQuery accepts a single-string tag and legacy-only input', () => {
  const r = resolveQuery({ includeTags: 'x', excludeTags: ['y', ''] });
  assert.deepEqual(r.filters.includeTags, ['x']);
  assert.deepEqual(r.filters.excludeTags, ['y']);
  assert.equal(r.hasText, false);
  assert.equal(r.canonicalText, 'tag:x -tag:y');
});

test('resolveQuery filter-only and empty', () => {
  assert.equal(resolveQuery({ text: 'tag:a' }).hasText, false);
  assert.equal(resolveQuery({}).hasText, false);
  assert.equal(resolveQuery({}).canonicalText, '');
});

test('resolveQuery surfaces parse errors', () => {
  assert.notEqual(resolveQuery({ text: 'a OR tag:x' }).error, null);
});

test('resolveQuery honours isFullTextSearch mode', () => {
  assert.equal(resolveQuery({ text: '"a, b"' }).ast.exact, true);
  const fts = resolveQuery({ text: '"a, b"', isFullTextSearch: true });
  assert.equal(fts.error, null);
  assert.equal(fts.ast.exact, false); // fts can't see punctuation: quotes only make a phrase
  const r = resolveQuery({ text: 'a or b', isFullTextSearch: true });
  assert.equal(r.ast.type, 'or');
  assert.equal(r.canonicalText, 'a OR b');
});

test('compileIlike keeps the space next to a ? wildcard', () => {
  assert.deepEqual(compileIlike(q('good ?ight')), {
    sql: "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || ' ' || '_' || NULLIF(search_normalize($13), '') || '%')",
    params: ['good ', 'ight'],
  });
});

test('compileIlike keeps the space next to a * wildcard', () => {
  assert.deepEqual(compileIlike(q('good *night')), {
    sql: "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || ' ' || '%' || NULLIF(search_normalize($13), '') || '%')",
    params: ['good ', 'night'],
  });
});

test('compileIlike space and punctuation boundaries around wildcards', () => {
  // leading space after a wildcard
  assert.deepEqual(compileIlike(q('a* b')), {
    sql: "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%' || ' ' || NULLIF(search_normalize($13), '') || '%')",
    params: ['a', ' b'],
  });
  // punctuation next to a wildcard counts as a space; apostrophes do not
  assert.deepEqual(
    compileIlike(q('x! ?y')).sql,
    "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || ' ' || '_' || NULLIF(search_normalize($13), '') || '%')"
  );
  assert.deepEqual(
    compileIlike(q("don'?t")).sql,
    "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '_' || NULLIF(search_normalize($13), '') || '%')"
  );
  // a punctuation-only piece between wildcards yields one space and no param
  const r = compileIlike(q('a*!*b'));
  assert.equal(
    r.sql,
    "subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($12), '') || '%' || ' ' || '%' || NULLIF(search_normalize($13), '') || '%')"
  );
  assert.deepEqual(r.params, ['a', 'b']);
});

const N = (n) => `NULLIF(search_normalize($${n}), '')`;

test('resolveQuery strips quotes from legacy title/tags so the canonical text re-parses', () => {
  const r = resolveQuery({
    text: 'rock',
    title: 'say "hi" now',
    includeTags: [' a"b ', '"'],
    excludeTags: '  c ',
  });
  assert.equal(r.filters.title, 'say hi now');
  assert.deepEqual(r.filters.includeTags, ['ab']);
  assert.deepEqual(r.filters.excludeTags, ['c']);
  assert.equal(r.canonicalText, 'rock title:"say hi now" tag:ab -tag:c');
  const again = parseQuery(r.canonicalText);
  assert.equal(again.error, null);
  assert.deepEqual(again.filters, r.filters);
  assert.equal(resolveQuery({ title: '""' }).filters.title, null);
});

test('appendLegacyFilters keeps legacy filters next to unparseable text', () => {
  assert.equal(
    appendLegacyFilters(' (a OR ', { title: 'x', includeTags: ['k'], startDate: '2026-01-01' }),
    '(a OR title:x tag:k date:>=2026-01-01'
  );
  assert.equal(appendLegacyFilters('a OR', {}), 'a OR');
  assert.equal(appendLegacyFilters(undefined, {}), '');
});

test('compileIlike treats a word-final ? as punctuation', () => {
  assert.deepEqual(compileIlike(q('what?')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || '%')`,
    params: ['what?'],
  });
  assert.deepEqual(compileIlike(q('are you ok?')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || '%')`,
    params: ['are you ok?'],
  });
  assert.deepEqual(compileIlike(q('why? because')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || '%')`,
    params: ['why? because'],
  });
  // inside a word it stays a one-character wildcard
  assert.deepEqual(compileIlike(q('go?d')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || '_' || ${N(13)} || '%')`,
    params: ['go', 'd'],
  });
  assert.deepEqual(compileIlike(q('?ood')), {
    sql: `subtitle.text_normalized LIKE ('%' || '_' || ${N(12)} || '%')`,
    params: ['ood'],
  });
  assert.deepEqual(compileIlike(q('g??d')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || '_' || '_' || ${N(13)} || '%')`,
    params: ['g', 'd'],
  });
  // a punctuation ? next to a * acts as a word boundary
  assert.deepEqual(compileIlike(q('ok?*')), {
    sql: `subtitle.text_normalized LIKE ('%' || ${N(12)} || ' ' || '%' || '%')`,
    params: ['ok?'],
  });
  // quoted (exact) text follows the same rule; a ? that isn't a wildcard is a literal ?
  assert.deepEqual(compileIlike(q('"ok?"')), {
    sql: 'subtitle.text ILIKE $12',
    params: ['%ok?%'],
  });
  assert.deepEqual(compileIlike(q('"g??d *night?"')), {
    sql: 'subtitle.text ILIKE $12',
    params: ['%g__d %night?%'],
  });
});

test('compileIlike ORs contraction variants, but not for quoted (exact) text', () => {
  const leaf = (n) =>
    `subtitle.text_normalized LIKE ('%' || NULLIF(search_normalize($${n}), '') || '%')`;
  assert.deepEqual(compileIlike(q('what is NOT bye')), {
    sql: `((${leaf(12)} OR ${leaf(13)}) AND NOT (${leaf(14)}))`,
    params: ['what is', "what's", 'bye'],
  });
  assert.deepEqual(compileIlike(q('"what is"')).params, ['%what is%']);
});

test('compileIlike ORs number variants, but not for quoted (exact) text', () => {
  assert.deepEqual(compileIlike(q('top 10')).params, ['top 10', 'top ten']);
  assert.deepEqual(compileIlike(q('"top 10"')).params, ['%top 10%']);
});
