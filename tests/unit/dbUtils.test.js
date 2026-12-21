const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeInput,
  buildSubtitleSearchQuery,
  buildFTSSearchQuery,
  buildTextSearchQuery,
  buildVideoSearchQuery,
} = require('../../api/utils/dbUtils');
const { resolveQuery } = require('../../api/utils/searchCompile');

// Distinctive user values: none of them may ever appear in the SQL text.
const USER_TEXT = 'zqxfoo, zqxbar NOT zqxbaz';
const USER_VALUES = ['zqxfoo', 'zqxbar', 'zqxbaz', 'zqxtitle', 'zqxtag', 'zqxurl'];

/** Param indexes referenced in the SQL, ignoring `--` comments. */
function referencedParams(sql) {
  const code = sql.replace(/--[^\n]*/g, '');
  return new Set([...code.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
}

function assertWellFormed({ sql, params }, compiledParams) {
  const refs = referencedParams(sql);
  // Every bound param is referenced (so Postgres can type it) and every reference is bound.
  for (let i = 1; i <= params.length; i++) assert.ok(refs.has(i), `$${i} is bound but unused`);
  for (const n of refs) assert.ok(n >= 1 && n <= params.length, `$${n} is referenced but unbound`);
  assert.equal(params[0], null, '$1 is always null');
  assert.deepEqual(params.slice(11), compiledParams, 'compiled params start at $12');
  for (const v of USER_VALUES) assert.ok(!sql.includes(v), `user value ${v} leaked into SQL`);
  assert.ok(!sql.includes('websearch_to_tsquery'));
  assert.ok(!/ILIKE \$1\b/.test(sql));
}

function searchParams(overrides) {
  const resolved = resolveQuery({ text: USER_TEXT, ...overrides });
  return {
    ...resolved,
    ...resolved.filters,
    title: 'zqxtitle',
    includeTags: ['zqxtag'],
    excludeTags: [],
    fetchSize: 10,
    lastFtsIndex: 20,
    isAscending: true,
    lastGroup: { id: 7, maxDate: '2026-01-01', maxUpdatedAt: 123 },
    ...overrides,
  };
}

test('buildTextSearchQuery binds the fixed params and appends the text match fragment', () => {
  const q = buildTextSearchQuery(searchParams());
  assertWellFormed(q, ['zqxfoo, zqxbar', 'zqxbaz']);
  assert.match(q.sql, /AND \(subtitle\.text_normalized LIKE .*\$12.* AND NOT \(.*\$13/);
  assert.deepEqual(q.params.slice(0, 11), [
    null,
    10,
    '%zqxtitle%',
    null,
    null,
    '2026-01-01',
    7,
    10,
    null, // empty excludeTags bind as NULL ("no filter")
    ['zqxtag'],
    '123',
  ]);
});

test('buildFTSSearchQuery uses the compiled tsquery in place of websearch_to_tsquery', () => {
  const q = buildFTSSearchQuery(searchParams({ isFullTextSearch: true }));
  assert.equal(
    (q.sql.match(/plainto_tsquery\('english', \$12\)/g) || []).length,
    4,
    'all four tsquery uses are replaced'
  );
  assertWellFormed(q, ['zqxfoo,', 'zqxbar', 'zqxbaz']);
  assert.deepEqual(q.params.slice(1, 11), [
    '10',
    '%zqxtitle%',
    null,
    null,
    null,
    null,
    20,
    null,
    ['zqxtag'],
    null,
  ]);
});

test('buildSubtitleSearchQuery filters with the text match, or TRUE for fetchAll / no text', () => {
  const base = searchParams({ videoUrl: 'zqxurl' });
  const q = buildSubtitleSearchQuery(base);
  assertWellFormed(q, ['zqxfoo, zqxbar', 'zqxbaz']);
  assert.equal(q.params[1], 'zqxurl');

  // FTS mode still uses default-mode matching (ANDed words).
  const fts = buildSubtitleSearchQuery(
    searchParams({ videoUrl: 'zqxurl', isFullTextSearch: true })
  );
  assertWellFormed(fts, ['zqxfoo,', 'zqxbar', 'zqxbaz']);
  assert.match(fts.sql, /text_normalized LIKE/);

  for (const p of [
    { ...base, fetchAll: true },
    { ...base, ast: null },
  ]) {
    const all = buildSubtitleSearchQuery(p);
    assertWellFormed(all, []);
    assert.match(all.sql, /AND TRUE\n/);
    assert.equal(all.params.length, 11);
  }
});

test('buildVideoSearchQuery binds only the fixed params', () => {
  const q = buildVideoSearchQuery(searchParams({ ast: null }));
  assertWellFormed(q, []);
  assert.equal(q.params.length, 11);
  assert.equal(q.params[7], null);
});

// sanitizeInput uses the Waterline/sails globals; stub them for the pure parts.
function withGlobals(fn) {
  return async () => {
    global.Video = { findOne: async () => undefined };
    global.sails = { sendNativeQuery: async () => ({ rows: [] }) };
    try {
      await fn();
    } finally {
      delete global.Video;
      delete global.sails;
    }
  };
}

test(
  'sanitizeInput merges query filters with legacy params',
  withGlobals(async () => {
    const r = await sanitizeInput({
      text: 'good ni*t tag:karaoke title:"a*b"',
      includeTags: 'collab',
      excludeTags: ['bye'],
      startDate: '2026-01-01',
    });
    assert.equal(r.hasText, true);
    assert.equal(r.ast.type, 'term');
    assert.equal(r.title, 'a%b');
    assert.deepEqual(r.includeTags, ['karaoke', 'collab']);
    assert.deepEqual(r.excludeTags, ['bye']);
    assert.equal(r.startDate, '2026-01-01');
    assert.equal(r.endDate, null);
    assert.equal(r.text, 'good ni*t tag:karaoke title:"a*b"', 'raw text is not wildcard-mapped');
    assert.equal(
      r.canonicalText,
      'good ni*t title:a*b tag:karaoke tag:collab -tag:bye date:2026-01-01..'
    );
    assert.ok(r.fetchSize > 0);
  })
);

test(
  'sanitizeInput: filter-only query has no text',
  withGlobals(async () => {
    const r = await sanitizeInput({ text: 'tag:karaoke' });
    assert.equal(r.hasText, false);
    assert.equal(r.ast, null);
    assert.deepEqual(r.includeTags, ['karaoke']);
  })
);

test(
  'sanitizeInput throws parse errors',
  withGlobals(async () => {
    await assert.rejects(sanitizeInput({ text: 'a OR tag:x' }), /tag/);
    await assert.rejects(sanitizeInput({ text: 'date:2026-13-01..' }), /Invalid date/);
  })
);

test(
  'sanitizeInput validates legacy dates after merging',
  withGlobals(async () => {
    await assert.rejects(
      sanitizeInput({ text: 'foo', startDate: 'garbage' }),
      /Invalid date format for startDate: garbage\. Expected YYYY-MM-DD\./
    );
    await assert.rejects(
      sanitizeInput({ endDate: '30/01/2026' }),
      /Invalid date format for endDate: 30\/01\/2026/
    );
    // A query date wins over (and so masks) a legacy one.
    const r = await sanitizeInput({ text: 'date:2026-01-01..', startDate: 'garbage' });
    assert.equal(r.startDate, '2026-01-01');
  })
);
