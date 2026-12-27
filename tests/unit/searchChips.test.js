const test = require('node:test');
const assert = require('node:assert/strict');
const { parseQuery, emptyFilters } = require('../../shared/searchQuery');
const {
  emptyModel,
  astToModel,
  modelToText,
  modelToEditText,
  toggleOp,
  toggleNot,
  removeChip,
  addFilterToken,
  filtersToChips,
  removeFilterChip,
  applyInput,
  finalizeInput,
} = require('../../shared/searchChips');

const c = (text, negated = false, isGroup = false) => ({ text, negated, isGroup });
const M = emptyModel();

test('astToModel flattens and auto-groups by precedence', () => {
  const m = (q, mode) => astToModel(parseQuery(q, { mode }).ast, { mode });
  assert.deepEqual(m('rock and roll'), {
    chips: [c('rock and roll')],
    ops: [],
    pendingNot: false,
  });
  assert.deepEqual(m('rock AND roll').chips, [c('rock'), c('roll')]);
  assert.deepEqual(m('a OR b AND c'), {
    chips: [c('a'), c('(b AND c)', false, true)],
    ops: ['OR'],
    pendingNot: false,
  });
  assert.deepEqual(m('(a OR b) NOT bye'), {
    chips: [c('(a OR b)', false, true), c('bye', true)],
    ops: ['AND'],
    pendingNot: false,
  });
});

test('toggleOp regroups', () => {
  const m = astToModel(parseQuery('a AND b AND c').ast);
  assert.deepEqual(toggleOp(m, 1).chips, [c('(a AND b)', false, true), c('c')]);
});

test('removeChip drops the adjacent op', () => {
  const m = astToModel(parseQuery('a OR b NOT c').ast); // [a] OR [(b AND NOT c)]
  assert.deepEqual(removeChip(m, 0), astToModel(parseQuery('b NOT c').ast));
});

test('applyInput: bare words wait in ilike mode', () => {
  assert.deepEqual(applyInput(M, 'rock and roll ', {}), {
    model: M,
    filterTokens: [],
    remaining: 'rock and roll ',
    error: null,
  });
});

test('applyInput: typing an operator commits the chip', () => {
  const r = applyInput(M, 'rock AND ', {});
  assert.deepEqual(r.model, { chips: [c('rock')], ops: ['AND'], pendingNot: false });
  assert.equal(r.remaining, '');
});

test('applyInput: NOT sets pendingNot, next commit is negated', () => {
  const r1 = applyInput(astToModel(parseQuery('a').ast), 'NOT ', {});
  assert.equal(r1.model.pendingNot, true);
  const r2 = finalizeInput(r1.model, 'bye', {});
  assert.deepEqual(r2.model, {
    chips: [c('a'), c('bye', true)],
    ops: ['AND'],
    pendingNot: false,
  });
});

test('applyInput: dash negates the whole phrase, like NOT', () => {
  // Like a bare phrase, it stays open until something follows it.
  assert.deepEqual(applyInput(M, '-one two ', {}).model.chips, []);
  const dash = applyInput(M, '-one two three AND ', {}).model;
  const not = applyInput(M, 'NOT one two three AND ', {}).model;
  assert.deepEqual(dash, not);
  assert.deepEqual(dash.chips, [c('one two three', true)]);
  assert.deepEqual(finalizeInput(M, '-bye', {}).model.chips, [c('bye', true)]);
  // The phrase before a `-phrase` commits as soon as the `-phrase` starts.
  const r = applyInput(M, 'good -good nig', {});
  assert.deepEqual(r.model.chips, [c('good')]);
  assert.equal(r.remaining, '-good nig');
});

test('applyInput: fts dash still negates one word', () => {
  const r = applyInput(M, '-one two ', { mode: 'fts' });
  assert.deepEqual(
    r.model.chips.map((x) => [x.text, x.negated]),
    [
      ['one', true],
      ['two', false],
    ]
  );
});

test('applyInput: completed filter tokens are extracted anywhere', () => {
  const r = applyInput(M, 'good tag:karaoke ni', {});
  assert.deepEqual(r.filterTokens, [{ field: 'tag', negated: false, value: 'karaoke' }]);
  assert.deepEqual(r.model.chips, [c('good')]); // text before a filter commits as its own chip
  assert.equal(r.remaining, 'ni');
  assert.deepEqual(applyInput(M, 'tag:"two wo', {}).filterTokens, []); // open quote: not complete
});

test('applyInput: closing bracket commits a group chip', () => {
  assert.equal(applyInput(M, '(a OR b', {}).remaining, '(a OR b');
  assert.deepEqual(applyInput(M, '(a OR b)', {}).model.chips, [c('(a OR b)', false, true)]);
});

test('applyInput: filter inside a group is an error and is not extracted', () => {
  const r = applyInput(M, '(a OR tag:x)', {});
  assert.match(r.error, /tag/);
  assert.equal(r.model.chips.length, 0);
});

test('applyInput: fts mode commits each word on space', () => {
  assert.deepEqual(applyInput(M, 'good night ', { mode: 'fts' }).model, {
    chips: [c('good'), c('night')],
    ops: ['AND'],
    pendingNot: false,
  });
});

test('finalizeInput commits remaining text and regroups', () => {
  const r = finalizeInput(applyInput(M, 'a OR ', {}).model, 'b AND c', {});
  assert.deepEqual(r.model.chips, [c('a'), c('(b AND c)', false, true)]);
  assert.match(finalizeInput(M, '(a OR b', {}).error, /\)/);
});

test('pasting a full query splits chips and filters', () => {
  const r = finalizeInput(M, '(rock OR roll) NOT bye tag:karaoke', {});
  assert.deepEqual(r.model.chips, [c('(rock OR roll)', false, true), c('bye', true)]);
  assert.deepEqual(r.filterTokens, [{ field: 'tag', negated: false, value: 'karaoke' }]);
});

test('filter chips', () => {
  let f = addFilterToken(emptyFilters(), { field: 'tag', negated: true, value: 'collab' });
  f = addFilterToken(f, { field: 'date', negated: false, value: '2026-10-01..2026-10-30' });
  assert.deepEqual(
    filtersToChips(f).map((x) => [x.negated, x.text]),
    [
      [true, 'collab'],
      [false, '10-01..10-30'],
    ]
  );
  assert.deepEqual(removeFilterChip(f, filtersToChips(f)[0]).excludeTags, []);
  assert.ok(addFilterToken(f, { field: 'date', negated: false, value: '2026-99-01' }).error);
});

test('modelToText joins with ops and NOT, dropping pending state', () => {
  const m = { chips: [c('a'), c('(b OR c)', true, true)], ops: ['OR', 'AND'], pendingNot: true };
  assert.equal(modelToText(m), 'a OR NOT (b OR c)');
  assert.equal(modelToText(M), '');
});

test('toggleNot negates and un-negates a chip', () => {
  const m = astToModel(parseQuery('a AND b').ast);
  const n = toggleNot(m, 1);
  assert.deepEqual(n.chips, [c('a'), c('b', true)]);
  assert.deepEqual(toggleNot(n, 1).chips, [c('a'), c('b')]);
});

test('removeChip removes the op on the left, or on the right for index 0', () => {
  const m = astToModel(parseQuery('a OR b OR c').ast);
  assert.deepEqual(removeChip(m, 2).chips, [c('a'), c('b')]);
  assert.deepEqual(removeChip(m, 2).ops, ['OR']);
  assert.deepEqual(removeChip(m, 0).chips, [c('b'), c('c')]);
  assert.deepEqual(removeChip(removeChip(M, 0), 0), M);
});

test('addFilterToken: title replaces, tags dedupe, dates intersect, negation limits', () => {
  let f = addFilterToken(emptyFilters(), { field: 'title', negated: false, value: 'one' });
  f = addFilterToken(f, { field: 'title', negated: false, value: 'two' });
  assert.equal(f.title, 'two');
  f = addFilterToken(f, { field: 'tag', negated: false, value: 'x' });
  f = addFilterToken(f, { field: 'tag', negated: false, value: 'x' });
  assert.deepEqual(f.includeTags, ['x']);
  f = addFilterToken(f, { field: 'date', negated: false, value: '2026-01-01..2026-12-31' });
  f = addFilterToken(f, { field: 'date', negated: false, value: '>=2026-03-01' });
  assert.equal(f.startDate, '2026-03-01');
  assert.equal(f.endDate, '2026-12-31');
  assert.ok(addFilterToken(f, { field: 'date', negated: false, value: '<2026-02-01' }).error);
  assert.ok(addFilterToken(f, { field: 'title', negated: true, value: 'q' }).error);
  assert.ok(addFilterToken(f, { field: 'date', negated: false, value: '2026-01-01 foo' }).error);
  assert.ok(addFilterToken(f, { field: 'tag', negated: false, value: '' }).error);
});

test('filtersToChips text and removal', () => {
  let f = addFilterToken(emptyFilters(), { field: 'title', negated: false, value: 'big' });
  f = addFilterToken(f, { field: 'tag', negated: false, value: 'karaoke' });
  f = addFilterToken(f, { field: 'date', negated: false, value: '2025-12-01..2026-01-31' });
  const chips = filtersToChips(f);
  assert.deepEqual(
    chips.map((x) => x.text),
    ['big', 'karaoke', '2025-12-01..2026-01-31']
  );
  assert.equal(new Set(chips.map((x) => x.key)).size, 3);
  const g = removeFilterChip(removeFilterChip(removeFilterChip(f, chips[0]), chips[1]), chips[2]);
  assert.deepEqual(g, emptyFilters());
  const open = addFilterToken(emptyFilters(), {
    field: 'date',
    negated: false,
    value: '>=2026-03-01',
  });
  assert.equal(filtersToChips(open)[0].value, '>=2026-03-01');
  const openEnd = addFilterToken(emptyFilters(), {
    field: 'date',
    negated: false,
    value: '<2026-03-01',
  });
  assert.equal(filtersToChips(openEnd)[0].text, '<=2026-02-28');
  const oneDay = { ...emptyFilters(), startDate: '2026-12-19', endDate: '2026-12-19' };
  assert.equal(filtersToChips(oneDay)[0].text, '2026-12-19');
  assert.equal(filtersToChips(oneDay)[0].value, '2026-12-19');
  assert.equal(filtersToChips(open)[0].text, '>=2026-03-01');
  const excluded = addFilterToken(emptyFilters(), { field: 'tag', negated: true, value: 'collab' });
  assert.deepEqual(
    filtersToChips(excluded).map((x) => [x.negated, x.text, x.value]),
    [[true, 'collab', 'collab']]
  );
  assert.deepEqual(parseQuery('date:2026-12-19').filters, {
    ...emptyFilters(),
    startDate: '2026-12-19',
    endDate: '2026-12-19',
  });
});

test('applyInput: quoted phrase commits on space and a trailing word run waits', () => {
  const r = applyInput(M, '"a b" rock ', {});
  assert.deepEqual(r.model.chips, [c('"a b"')]); // quotes kept: they mean exact text
  assert.equal(r.remaining, 'rock ');
});

test('applyInput: word run is committed once a filter or operator follows it', () => {
  const r = applyInput(M, 'rock roll OR ', {});
  assert.deepEqual(r.model, { chips: [c('rock roll')], ops: ['OR'], pendingNot: false });
});

test('applyInput: operator without trailing space is not yet committed', () => {
  assert.equal(applyInput(M, 'rock AND', {}).remaining, 'rock AND');
});

test('applyInput: leading OR and consecutive operators are errors, a leading AND is absorbed', () => {
  const r = applyInput(M, 'OR a ', {});
  assert.match(r.error, /OR/);
  assert.equal(r.remaining, 'OR a ');
  assert.deepEqual(applyInput(M, 'AND ', {}).model, M);
  const r2 = applyInput(applyInput(M, 'a OR ', {}).model, 'AND b ', {});
  assert.match(r2.error, /AND/);
});

test('applyInput: filter tokens with AND/NOT/dash, and AND next to a filter is absorbed', () => {
  const r = applyInput(M, 'a AND tag:x AND -tag:y NOT tag:z "q" ', {});
  assert.deepEqual(r.filterTokens, [
    { field: 'tag', negated: false, value: 'x' },
    { field: 'tag', negated: true, value: 'y' },
    { field: 'tag', negated: true, value: 'z' },
  ]);
  assert.deepEqual(r.model.chips, [c('a'), c('"q"')]);
  assert.equal(r.error, null);
});

test('applyInput: filter errors (OR, negated title, bad date) leave the text in place', () => {
  const orErr = applyInput(M, 'a OR tag:x ', {});
  assert.match(orErr.error, /OR/);
  assert.deepEqual(orErr.filterTokens, []);
  assert.equal(orErr.remaining, 'tag:x ');
  assert.match(applyInput(M, '-title:x ', {}).error, /negated/);
  const r = applyInput(M, 'date:2026-99-01 ', {});
  assert.ok(r.error);
  assert.equal(r.remaining, 'date:2026-99-01 ');
  assert.deepEqual(r.filterTokens, []);
});

test('applyInput: quoted filter value and spaced colon', () => {
  const r = applyInput(M, 'tag:"two words" title: big ', {});
  assert.deepEqual(r.filterTokens, [
    { field: 'tag', negated: false, value: 'two words' },
    { field: 'title', negated: false, value: 'big' },
  ]);
  assert.equal(r.remaining, '');
});

test('applyInput: pending trailing op survives regroup', () => {
  const r = applyInput(M, 'a OR b AND c OR ', { mode: 'fts' });
  assert.deepEqual(r.model.chips, [c('a'), c('(b c)', false, true)]); // fts writes AND implicitly
  assert.deepEqual(r.model.ops, ['OR', 'OR']);
});

test('applyInput: fts lowercase or is an operator', () => {
  const r = applyInput(M, 'a or b ', { mode: 'fts' });
  assert.deepEqual(r.model.chips, [c('a'), c('b')]);
  assert.deepEqual(r.model.ops, ['OR']);
});

test('applyInput: negated group via NOT', () => {
  const r = applyInput(M, 'NOT (a OR b)', {});
  assert.equal(r.model.pendingNot, false);
  assert.deepEqual(r.model.chips, [c('(a OR b)', true, true)]);
});

test('applyInput does not mutate its input model', () => {
  const m = astToModel(parseQuery('a OR b').ast);
  const copy = JSON.parse(JSON.stringify(m));
  applyInput(m, 'c AND ', {});
  finalizeInput(m, 'd', {});
  assert.deepEqual(m, copy);
});

test('finalizeInput: dangling operator is dropped, errors keep the model', () => {
  const r = finalizeInput(M, 'a AND', {});
  assert.deepEqual(r.model, { chips: [c('a')], ops: [], pendingNot: false });
  const m = astToModel(parseQuery('a').ast);
  const bad = finalizeInput(m, '(b OR tag:x)', {});
  assert.ok(bad.error);
  assert.deepEqual(bad.model, m);
  assert.deepEqual(bad.filterTokens, []);
});

test('finalizeInput: unclosed quote is lenient, empty input is a no-op', () => {
  assert.deepEqual(finalizeInput(M, '"abc', {}).model.chips, [c('"abc"')]);
  assert.deepEqual(finalizeInput(M, '', {}), { model: M, filterTokens: [], error: null });
});

// ---- typed (one character at a time) must mean the same as pasted ----

// Feeds each character like the search box does: the next input is the returned
// `remaining` plus the new character, with the returned model carried along.
function typed(text, opts) {
  let model = emptyModel();
  let remaining = '';
  const filterTokens = [];
  let error = null;
  for (const ch of text) {
    const r = applyInput(model, remaining + ch, opts);
    model = r.model;
    remaining = r.remaining;
    filterTokens.push(...r.filterTokens);
    error = error || r.error;
  }
  const f = finalizeInput(model, remaining, opts);
  filterTokens.push(...f.filterTokens);
  return { model: f.model, filterTokens, error: error || f.error };
}

const TYPED_CASES = [
  'good - night',
  'wait ... what',
  "I - I don't know",
  'a AND NOT tag:x b',
  'a NOT tag:x',
  'NOT -tag:x a',
  'NOT tag:x a',
  'rock tag:k -tag:c roll',
  '(a OR b) NOT tag:x c',
  'good tag:karaoke night',
  'tag:x AND a',
  'a AND tag:x AND b',
  'tag:x AND tag:y AND a AND b',
  'rock and roll tag:"two words" -bye',
  'title: big a b',
  '(a OR b) c date:2026-01-01..2026-02-01',
  'NOT (a OR b) tag:x "q r"',
];

for (const mode of ['ilike', 'fts']) {
  test(`typed equals pasted equals parseQuery (${mode})`, () => {
    const opts = { mode };
    for (const text of TYPED_CASES) {
      const pasted = finalizeInput(emptyModel(), text, opts);
      const t = typed(text, opts);
      assert.equal(pasted.error, null, text);
      assert.equal(t.error, null, text);
      assert.deepEqual(t.model, pasted.model, text);
      assert.deepEqual(t.filterTokens, pasted.filterTokens, text);
      const parsed = parseQuery(text, opts);
      assert.equal(parsed.error, null, text);
      assert.deepEqual(pasted.model, astToModel(parsed.ast, opts), text);
      let f = emptyFilters();
      for (const tok of pasted.filterTokens) f = addFilterToken(f, tok);
      assert.deepEqual(f, parsed.filters, text);
    }
  });
}

test('a NOT typed in an earlier call negates the filter that follows', () => {
  const r1 = applyInput(applyInput(M, 'a AND ', {}).model, 'NOT ', {});
  const r2 = applyInput(r1.model, 'tag:x ', {});
  assert.deepEqual(r2.filterTokens, [{ field: 'tag', negated: true, value: 'x' }]);
  assert.deepEqual(r2.model, { chips: [c('a')], ops: [], pendingNot: false });
});

test('OR before or after a filter is an error whether typed or pasted', () => {
  for (const text of ['a OR tag:x b', 'tag:x OR a', 'a OR NOT tag:x']) {
    assert.ok(parseQuery(text).error, text);
    assert.match(finalizeInput(M, text, {}).error, /OR/, text);
    assert.match(typed(text, {}).error, /OR/, text);
  }
});

test('finalizeInput: text around a filter commits as separate chips', () => {
  const r = finalizeInput(M, 'good tag:karaoke night', {});
  assert.deepEqual(r.model, astToModel(parseQuery('good tag:karaoke night').ast));
  assert.deepEqual(r.model, { chips: [c('good'), c('night')], ops: ['AND'], pendingNot: false });
});

test('fts: typing a lone dash keeps it pending until a space follows', () => {
  const r = applyInput(M, 'good -', { mode: 'fts' });
  assert.equal(r.remaining, '-');
  const r2 = applyInput(r.model, 'NOT ', { mode: 'fts' });
  assert.match(applyInput(r2.model, '? ', { mode: 'fts' }).error, /nothing to search for/i);
});

test('modelToEditText keeps pending operators and round-trips through finalizeInput', () => {
  const typed = applyInput(M, 'a OR b OR c AND NOT ', {}).model;
  assert.equal(modelToEditText(typed), 'a OR b OR c AND NOT');
  const m = astToModel(parseQuery('a OR b OR c').ast);
  assert.equal(modelToEditText(m), 'a OR b OR c');
  assert.equal(modelToEditText(M), '');
  const grouped = finalizeInput(M, `(${modelToEditText(m)}) date:2026-10-01`, {});
  assert.equal(grouped.error, null);
  assert.deepEqual(grouped.model.chips, [c('(a OR b OR c)', false, true)]);
  assert.deepEqual(grouped.filterTokens, [{ field: 'date', negated: false, value: '2026-10-01' }]);
});
