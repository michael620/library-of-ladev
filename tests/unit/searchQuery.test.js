const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseQuery,
  serializeQuery,
  emptyFilters,
  hasSearchableChars,
  tokenize,
} = require('../../shared/searchQuery');

const t = (value, extra) => ({
  type: 'term',
  value,
  phrase: /\s/.test(value),
  exact: false,
  ...extra,
});

test('plain words form one phrase in ilike mode', () => {
  assert.deepEqual(parseQuery('good night').ast, t('good night'));
});
test('plain words are ANDed in fts mode', () => {
  assert.deepEqual(parseQuery('good night', { mode: 'fts' }).ast, {
    type: 'and',
    children: [t('good'), t('night')],
  });
});
test('operators split phrases and respect precedence', () => {
  assert.deepEqual(parseQuery('good night NOT bye').ast, {
    type: 'and',
    children: [t('good night'), { type: 'not', child: t('bye') }],
  });
  assert.deepEqual(parseQuery('a OR b AND c').ast, {
    type: 'or',
    children: [t('a'), { type: 'and', children: [t('b'), t('c')] }],
  });
  assert.deepEqual(parseQuery('(a OR b) NOT c').ast, {
    type: 'and',
    children: [
      { type: 'or', children: [t('a'), t('b')] },
      { type: 'not', child: t('c') },
    ],
  });
});
test('dash negates the following phrase, like NOT', () => {
  assert.deepEqual(parseQuery('good night -bye now').ast, {
    type: 'and',
    children: [t('good night'), { type: 'not', child: t('bye now', { phrase: true }) }],
  });
  assert.deepEqual(parseQuery('-one two three').ast, parseQuery('NOT one two three').ast);
  assert.deepEqual(parseQuery('-bye').ast, { type: 'not', child: t('bye') });
  assert.deepEqual(parseQuery('-bye now AND x').ast, {
    type: 'and',
    children: [{ type: 'not', child: t('bye now', { phrase: true }) }, t('x')],
  });
  assert.deepEqual(parseQuery('-"bye now"').ast, {
    type: 'not',
    child: t('bye now', { phrase: true, exact: true }),
  });
  assert.deepEqual(parseQuery('x-ray').ast, t('x-ray'));
});
test('lowercase operator words are text in ilike mode', () => {
  for (const q of ['rock and roll', 'not now', 'or else'])
    assert.deepEqual(parseQuery(q).ast, t(q));
});
test('lowercase or is an operator in fts mode only', () => {
  assert.deepEqual(parseQuery('a or b', { mode: 'fts' }).ast, {
    type: 'or',
    children: [t('a'), t('b')],
  });
});
test('quotes match exact text in ilike mode and make a phrase in fts mode', () => {
  assert.deepEqual(parseQuery('"not now"').ast, t('not now', { phrase: true, exact: true }));
  assert.deepEqual(
    parseQuery('"what, why?"').ast,
    t('what, why?', { phrase: true, exact: true })
  );
  assert.deepEqual(parseQuery('"..."').ast, t('...', { phrase: true, exact: true }));
  assert.deepEqual(
    parseQuery('"good night"', { mode: 'fts' }).ast,
    t('good night', { phrase: true })
  );
});
test('parses punctuation-heavy subtitle text', () => {
  for (const q of [
    "I'm happy",
    'what, why?',
    '10:30',
    "don't stop",
    'ratio 3:1',
    'wow!!',
    'wait -- what',
    'a - b',
  ])
    assert.equal(parseQuery(q).error, null, q);
  assert.deepEqual(parseQuery("I'm happy NOT sad").ast, {
    type: 'and',
    children: [t("I'm happy"), { type: 'not', child: t('sad') }],
  });
});
test('unknown fields are literal text', () => {
  assert.deepEqual(parseQuery('foo:bar').ast, t('foo:bar'));
});
test('text field; exact: is no longer a field', () => {
  assert.deepEqual(parseQuery('text:foo').ast, t('foo'));
  assert.deepEqual(parseQuery('text:"a, b"').ast, t('a, b', { phrase: true, exact: true }));
  assert.deepEqual(parseQuery('exact:foo').ast, t('exact:foo'));
});
test('extracts filters from top-level AND terms', () => {
  const r = parseQuery(
    'rock tag:karaoke -tag:collab NOT tag:"two words" title:"Dev stream" date:2026-10-01..2026-10-30'
  );
  assert.deepEqual(r.ast, t('rock'));
  assert.deepEqual(r.filters, {
    title: 'Dev stream',
    includeTags: ['karaoke'],
    excludeTags: ['collab', 'two words'],
    startDate: '2026-10-01',
    endDate: '2026-10-30',
  });
});
test('field names are case-insensitive and tolerate a space after the colon', () => {
  assert.deepEqual(parseQuery('Tag: karaoke').filters.includeTags, ['karaoke']);
});
test('filter-only query has null ast', () => {
  assert.equal(parseQuery('tag:karaoke').ast, null);
});
test('date forms', () => {
  const d = (q) => {
    const f = parseQuery(q).filters;
    return [f.startDate, f.endDate];
  };
  assert.deepEqual(d('date:2026-10-01...2026-10-30'), ['2026-10-01', '2026-10-30']);
  assert.deepEqual(d('date:2026-10-01..'), ['2026-10-01', null]);
  assert.deepEqual(d('date:..2026-10-30'), [null, '2026-10-30']);
  assert.deepEqual(d('date:>=2026-10-01'), ['2026-10-01', null]);
  assert.deepEqual(d('date:>2026-10-01'), ['2026-10-02', null]);
  assert.deepEqual(d('date:<2026-10-01'), [null, '2026-09-30']);
  assert.deepEqual(d('date:2026-10-05'), ['2026-10-05', '2026-10-05']);
  assert.deepEqual(d('date:2026-10-01.. date:..2026-10-30'), ['2026-10-01', '2026-10-30']);
});
test('filter errors', () => {
  assert.match(parseQuery('a OR tag:x').error, /tag/);
  assert.match(parseQuery('(a tag:x)').error, /tag/);
  assert.match(parseQuery('title:a title:b').error, /title/);
  assert.match(parseQuery('date:2026-13-01').error, /date/);
  assert.match(parseQuery('date:2026-10-30..2026-10-01').error, /date/);
});
test('structural errors', () => {
  assert.notEqual(parseQuery('(a OR b').error, null);
  assert.notEqual(parseQuery('a OR').error, null);
  assert.notEqual(parseQuery('a)').error, null);
});
test('unclosed trailing quote is closed leniently', () => {
  assert.deepEqual(parseQuery('good "night').ast, {
    type: 'and',
    children: [t('good'), t('night', { phrase: true, exact: true })],
  });
});
test('rejects terms with no searchable characters', () => {
  for (const q of ['*', '???', '!!', 'a OR ?!'])
    assert.match(parseQuery(q).error, /nothing to search for/i, q);
});
test('limits', () => {
  assert.match(parseQuery('a'.repeat(501)).error, /long/);
  // filter tokens don't count towards the text limit...
  const tags = Array.from({ length: 60 }, (_, i) => `tag:"some long tag ${i}"`).join(' ');
  assert.ok(tags.length > 500);
  const r = parseQuery(`${'a'.repeat(400)} ${tags}`);
  assert.equal(r.error, null);
  assert.equal(r.filters.includeTags.length, 60);
  assert.equal(parseQuery(`-tag:x ${'a'.repeat(500)} date:2026-01-01..`).error, null);
  assert.match(parseQuery(`${'a'.repeat(501)} tag:x`).error, /long/);
  // ...but the whole query has a hard cap
  assert.match(parseQuery(`a ${'tag:x '.repeat(400)}`).error, /long/);
  assert.match(
    parseQuery(Array.from({ length: 21 }, (_, i) => `w${i}`).join(' AND ')).error,
    /terms/
  );
});
test('empty input', () => {
  assert.deepEqual(parseQuery('  '), { ast: null, filters: emptyFilters(), error: null });
});
test('serializeQuery round-trips', () => {
  for (const [q, mode] of [
    ['good night NOT bye', 'ilike'],
    ['(a OR b) NOT c', 'ilike'],
    ['"good night" or x', 'fts'],
    ['"what, why?" tag:karaoke -tag:"two words" date:2026-10-01..', 'ilike'],
    ['"not now" AND "x AND y"', 'ilike'],
    ['"a" b -"x, y" ("smile :)" OR hi)', 'ilike'],
    ['text:AND', 'ilike'],
  ]) {
    const r = parseQuery(q, { mode });
    assert.deepEqual(parseQuery(serializeQuery(r, { mode }), { mode }), r, q);
  }
  assert.equal(
    serializeQuery(parseQuery('rock date:2026-10-01...2026-10-30 Tag: k')),
    'rock tag:k date:2026-10-01..2026-10-30'
  );
  // quotes are exact in ilike mode, so a normalized term that needs quoting uses text:
  assert.equal(serializeQuery(parseQuery('text:AND')), 'text:AND');
  assert.equal(serializeQuery(parseQuery('date:2026-10-01..')), 'date:>=2026-10-01');
  assert.equal(serializeQuery(parseQuery('date:..2026-10-01')), 'date:<=2026-10-01');
});
test('serializeQuery groups a top-level OR when filters follow', () => {
  for (const mode of ['ilike', 'fts']) {
    for (const [text, filters] of [
      ['a OR b OR c', { startDate: '2026-10-01', endDate: '2026-10-30' }],
      ['a OR b', { includeTags: ['k'] }],
      ['a OR b', { title: 'x' }],
    ]) {
      const r = { ...parseQuery(text, { mode }), filters: { ...emptyFilters(), ...filters } };
      const out = serializeQuery(r, { mode });
      assert.deepEqual(parseQuery(out, { mode }), r, `${mode}: ${out}`);
    }
  }
  assert.equal(
    serializeQuery({
      ...parseQuery('a OR b'),
      filters: { ...emptyFilters(), startDate: '2026-10-01' },
    }),
    '(a OR b) date:>=2026-10-01'
  );
  assert.equal(serializeQuery(parseQuery('a OR b')), 'a OR b');
});
test('serializeQuery keeps bare phrases apart in ilike mode', () => {
  for (const q of ['NOT -z b', 'x-ray NOT NOT night AND or', '"a b" c']) {
    const r = parseQuery(q);
    assert.deepEqual(parseQuery(serializeQuery(r)), r, q);
  }
});
test('dash runs and a lone dash stay text', () => {
  assert.deepEqual(parseQuery('wait -- what').ast, t('wait -- what'));
  assert.deepEqual(parseQuery('a - b').ast, t('a - b'));
});

test('fts mode ignores punctuation-only bare words', () => {
  const fts = { mode: 'fts' };
  assert.deepEqual(parseQuery('good - night', fts).ast, {
    type: 'and',
    children: [t('good'), t('night')],
  });
  assert.deepEqual(parseQuery('wait ... what', fts).ast, {
    type: 'and',
    children: [t('wait'), t('what')],
  });
  assert.deepEqual(parseQuery("I - I don't know", fts).ast, {
    type: 'and',
    children: [t('I'), t('I'), t("don't"), t('know')],
  });
  for (const q of ['good - night', 'wait ... what', "I - I don't know"]) {
    const r = parseQuery(q, fts);
    assert.equal(r.error, null, q);
    const text = serializeQuery(r, fts);
    assert.deepEqual(parseQuery(text, fts), r, q);
    assert.equal(serializeQuery(parseQuery(text, fts), fts), text, q);
  }
  // nothing searchable left, or an explicit operand: still an error
  for (const q of ['-', '... ?', 'a OR !!', 'NOT ?', 'a -!!', 'text: !!'])
    assert.notEqual(parseQuery(q, fts).error, null, q);
  assert.match(parseQuery('- ...', fts).error, /nothing to search for/i);
  assert.match(parseQuery('NOT ?', fts).error, /nothing to search for/i);
  // default mode is unchanged
  assert.deepEqual(parseQuery('good - night').ast, t('good - night'));
  assert.match(parseQuery('!!').error, /nothing to search for/i);
});
