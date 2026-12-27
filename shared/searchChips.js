/**
 * Chip model and typing rules for the structured search box.
 *
 * Pure logic, shared by the client bundle (CommonJS, no dependencies besides
 * ./searchQuery). Text terms and groups are chips inside the search box with
 * AND/OR labels between them; filters (title/tag/date) live in a separate row.
 *
 * TextModel invariant: `ops.length` is `chips.length - 1`, or `chips.length`
 * when an operator was typed after the last chip and is waiting for the next one.
 */

const {
  tokenize,
  parseQuery,
  serializeNode,
  emptyFilters,
  dateValue,
  FILTER_FIELDS,
} = require('./searchQuery');

const modeOf = (opts) => (opts && opts.mode === 'fts' ? 'fts' : 'ilike');
const optsOf = (opts) => ({ mode: modeOf(opts) });
const isSpaceAt = (s, i) => i >= 0 && i < s.length && /\s/.test(s[i]);

// ---------------------------------------------------------------------------
// Text model
// ---------------------------------------------------------------------------

function emptyModel() {
  return { chips: [], ops: [], pendingNot: false };
}

const isCompound = (node) => node.type === 'and' || node.type === 'or';

/** Chip for a node. A `not` becomes a negated chip, a compound node a group chip. */
function nodeToChip(node, opts) {
  const negated = node.type === 'not';
  const inner = negated ? node.child : node;
  const compound = isCompound(inner);
  const text = serializeNode(inner, opts);
  return { text: compound ? `(${text})` : text, negated, isGroup: compound };
}

/** Children of an and/or node with same-type nesting flattened. */
function flatten(node) {
  return node.children.flatMap((c) => (c.type === node.type ? flatten(c) : [c]));
}

function astToModel(ast, opts) {
  const o = optsOf(opts);
  if (!ast) return emptyModel();
  if (isCompound(ast)) {
    const children = flatten(ast);
    return {
      chips: children.map((c) => nodeToChip(c, o)),
      ops: children.slice(1).map(() => ast.type.toUpperCase()),
      pendingNot: false,
    };
  }
  return { chips: [nodeToChip(ast, o)], ops: [], pendingNot: false };
}

/** Pending trailing operator and pendingNot are dropped. */
function modelToText(model) {
  return model.chips
    .map(
      (chip, i) =>
        `${i > 0 ? ` ${model.ops[i - 1]} ` : ''}${chip.negated ? 'NOT ' : ''}${chip.text}`
    )
    .join('');
}

/** Like modelToText, but keeps a pending trailing operator / NOT, for editing as plain text. */
function modelToEditText(model) {
  const parts = [modelToText(model)];
  if (hasTrailingOp(model)) parts.push(model.ops[model.ops.length - 1]);
  if (model.pendingNot) parts.push('NOT');
  return parts.filter(Boolean).join(' ');
}

/** Re-parses the model text so precedence grouping is shown. Unparseable models are returned as is. */
function regroup(model, opts) {
  const r = parseQuery(modelToText(model), optsOf(opts));
  if (r.error) return { chips: model.chips.slice(), ops: model.ops.slice(), pendingNot: false };
  return astToModel(r.ast, opts);
}

const hasTrailingOp = (model) => model.chips.length > 0 && model.ops.length === model.chips.length;

/** Re-attaches the pending operator / NOT of `before` to a regrouped model. */
function withPending(before, after) {
  const ops =
    hasTrailingOp(before) && after.chips.length > 0
      ? [...after.ops, before.ops[before.ops.length - 1]]
      : after.ops;
  return { chips: after.chips, ops, pendingNot: before.pendingNot };
}

function toggleOp(model, index, opts) {
  if (index < 0 || index >= model.ops.length) return model;
  const ops = model.ops.slice();
  ops[index] = ops[index] === 'AND' ? 'OR' : 'AND';
  const next = { ...model, ops };
  return withPending(next, regroup(next, opts));
}

function toggleNot(model, index, opts) {
  if (index < 0 || index >= model.chips.length) return model;
  const chips = model.chips.map((c, i) => (i === index ? { ...c, negated: !c.negated } : c));
  const next = { ...model, chips };
  return withPending(next, regroup(next, opts));
}

function removeChip(model, index, opts) {
  if (index < 0 || index >= model.chips.length) return model;
  const chips = model.chips.filter((_, i) => i !== index);
  const ops = model.ops.slice();
  if (ops.length) ops.splice(index > 0 ? index - 1 : 0, 1);
  const next = { ...model, chips, ops };
  return withPending(next, regroup(next, opts));
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function addFilterToken(filters, token) {
  const { field, negated, value } = token;
  const f = { ...emptyFilters(), ...filters };
  f.includeTags = [...f.includeTags];
  f.excludeTags = [...f.excludeTags];

  if (!FILTER_FIELDS.includes(field)) return { error: `Unknown filter "${field}:"` };
  if (typeof value !== 'string' || !value.trim()) return { error: `"${field}:" needs a value` };
  if (negated && field !== 'tag') return { error: `"${field}:" can't be negated` };

  if (field === 'title') {
    f.title = value;
  } else if (field === 'tag') {
    const list = negated ? f.excludeTags : f.includeTags;
    if (!list.includes(value)) list.push(value);
  } else {
    // Reuse the query parser so the date forms and validation stay in one place.
    if (/[\s()"]/.test(value)) return { error: `Invalid date "${value}" in date: filter` };
    const r = parseQuery(`date:${value}`);
    if (r.error) return { error: r.error };
    const { startDate, endDate } = r.filters;
    if (startDate && (!f.startDate || startDate > f.startDate)) f.startDate = startDate;
    if (endDate && (!f.endDate || endDate < f.endDate)) f.endDate = endDate;
    if (f.startDate && f.endDate && f.startDate > f.endDate) {
      return { error: 'Invalid date range: the start date is after the end date' };
    }
  }
  return f;
}

function dateLabel(start, end) {
  if (start && end && start.slice(0, 4) === end.slice(0, 4)) {
    return `${start.slice(5)}..${end.slice(5)}`;
  }
  if (start && end) return `${start}..${end}`;
  return start ? `>=${start}` : `<=${end}`;
}

function filtersToChips(filters) {
  const f = { ...emptyFilters(), ...filters };
  const chips = [];
  if (f.title) {
    chips.push({
      key: 'title',
      field: 'title',
      negated: false,
      value: f.title,
      label: `title: ${f.title}`,
    });
  }
  for (const tag of f.includeTags) {
    chips.push({
      key: `tag:${tag}`,
      field: 'tag',
      negated: false,
      value: tag,
      label: `tag: ${tag}`,
    });
  }
  for (const tag of f.excludeTags) {
    chips.push({
      key: `-tag:${tag}`,
      field: 'tag',
      negated: true,
      value: tag,
      label: `-tag: ${tag}`,
    });
  }
  if (f.startDate || f.endDate) {
    chips.push({
      key: 'date',
      field: 'date',
      negated: false,
      value: dateValue(f.startDate, f.endDate),
      label: `date: ${dateLabel(f.startDate, f.endDate)}`,
    });
  }
  return chips;
}

function removeFilterChip(filters, chip) {
  const f = { ...emptyFilters(), ...filters };
  if (chip.field === 'title') return { ...f, title: null };
  if (chip.field === 'date') return { ...f, startDate: null, endDate: null };
  const key = chip.negated ? 'excludeTags' : 'includeTags';
  return { ...f, [key]: f[key].filter((t) => t !== chip.value) };
}

// ---------------------------------------------------------------------------
// Typing rules
// ---------------------------------------------------------------------------

/**
 * Splits `s` into top-level units, built on the query tokenizer so the definition
 * of a token lives in one place. Kinds:
 *   op     AND / OR / NOT (fts lowercase `or` included)
 *   group  `( ... )`, one unit up to the matching bracket (or the end if unclosed)
 *   words  ilike only: a maximal run of bare words (they form one phrase), with an optional
 *          leading `-` that negates the whole run
 *   term   a quoted phrase, `-"phrase"`, `text:` term, or (fts) a bare word or `-word`
 *   filter `title:` / `tag:` / `-tag:` / `date:` with its value
 *   noise  fts only: a punctuation-only bare word, ignored like the parser does
 *   stray  an unmatched `)`
 *   bad    a `-` that can't negate what follows
 */
function buildUnits(s, mode) {
  const tokens = tokenize(s, { mode });
  const units = [];
  let i = 0;

  const fieldUnit = (idx, minus) => {
    const ft = tokens[idx];
    const vt = tokens[idx + 1];
    const hasValue = !!vt && (vt.type === 'WORD' || vt.type === 'QUOTED');
    const lastTok = hasValue ? vt : ft;
    units.push({
      kind: FILTER_FIELDS.includes(ft.value) ? 'filter' : 'term',
      field: ft.value,
      minus,
      fieldStart: ft.start,
      start: minus ? tokens[idx - 1].start : ft.start,
      end: lastTok.end,
      value: hasValue ? vt.value : '',
      hasValue,
      dangling: !hasValue && idx + 1 >= tokens.length,
      lastTok,
    });
    return idx + (hasValue ? 2 : 1);
  };

  while (i < tokens.length) {
    const t = tokens[i];
    if (t.type === 'AND' || t.type === 'OR' || t.type === 'NOT') {
      units.push({ kind: 'op', op: t.type, start: t.start, end: t.end });
      i++;
    } else if (t.type === 'LPAREN') {
      let depth = 0;
      let j = i;
      for (; j < tokens.length; j++) {
        if (tokens[j].type === 'LPAREN') depth++;
        else if (tokens[j].type === 'RPAREN' && --depth === 0) break;
      }
      const matched = j < tokens.length;
      units.push({
        kind: 'group',
        start: t.start,
        end: matched ? tokens[j].end : s.length,
        matched,
      });
      i = matched ? j + 1 : tokens.length;
    } else if (t.type === 'NOISE') {
      units.push({ kind: 'noise', start: t.start, end: t.end });
      i++;
    } else if (t.type === 'RPAREN') {
      units.push({ kind: 'stray', start: t.start, end: t.end });
      i++;
    } else if (t.type === 'MINUS_PREFIX') {
      const n = tokens[i + 1];
      if (n && n.type === 'WORD' && mode !== 'fts') {
        // ilike: like NOT, `-` negates the whole run of bare words after it.
        let j = i + 1;
        while (j + 1 < tokens.length && tokens[j + 1].type === 'WORD') j++;
        units.push({ kind: 'words', start: t.start, end: tokens[j].end, minus: true });
        i = j + 1;
      } else if (n && (n.type === 'WORD' || n.type === 'QUOTED')) {
        units.push({ kind: 'term', start: t.start, end: n.end, lastTok: n });
        i += 2;
      } else if (n && n.type === 'FIELD') {
        i = fieldUnit(i + 1, true);
      } else {
        units.push({ kind: 'bad', start: t.start, end: t.end });
        i++;
      }
    } else if (t.type === 'FIELD') {
      i = fieldUnit(i, false);
    } else if (t.type === 'QUOTED' || (t.type === 'WORD' && mode === 'fts')) {
      units.push({ kind: 'term', start: t.start, end: t.end, lastTok: t });
      i++;
    } else {
      // ilike bare words: consecutive words are one phrase
      let j = i;
      while (j + 1 < tokens.length && tokens[j + 1].type === 'WORD') j++;
      units.push({ kind: 'words', start: t.start, end: tokens[j].end });
      i = j + 1;
    }
  }
  return units;
}

/** A unit is complete when whitespace follows it, or immediately for a matched depth-0 `)`. */
function isComplete(unit, s) {
  switch (unit.kind) {
    case 'group':
      return unit.matched;
    case 'stray':
    case 'bad':
      return true;
    case 'words':
    case 'noise':
      return isSpaceAt(s, unit.end);
    case 'op':
      return isSpaceAt(s, unit.end);
    default:
      if (unit.hasValue === false) return !unit.dangling; // `tag:` + something else: an error, not "still typing"
      return (unit.lastTok.type !== 'QUOTED' || unit.lastTok.closed) && isSpaceAt(s, unit.end);
  }
}

/**
 * Commits complete units, in order, as chips, operators and filter tokens. Filter units
 * (anywhere at the top level) become tokens; the text before them commits as its own chip,
 * so typing and pasting mean the same as `parseQuery`.
 */
function commitUnits(model, s, opts, final) {
  const mode = modeOf(opts);
  const units = buildUnits(s, mode);
  const chips = model.chips.slice();
  const ops = model.ops.slice();
  const filterTokens = [];
  let pendingNot = model.pendingNot;
  let error = null;
  let stop = units.length;

  for (let idx = 0; idx < units.length; idx++) {
    const u = units[idx];
    const next = units[idx + 1];
    // A phrase ends once the next unit is complete, or as soon as a `-phrase` starts (the
    // `-` can't continue it, unlike e.g. `AN`, which may become `AND` or `ANDROID`).
    const ready =
      final ||
      (u.kind === 'words'
        ? !!next && (isComplete(next, s) || (next.kind === 'words' && !!next.minus))
        : isComplete(u, s));
    if (!ready) {
      stop = idx;
      break;
    }

    if (u.kind === 'noise') {
      // e.g. the `-` in `good - night` (fts): ignored, as the parser does. Right after a NOT
      // (possibly typed in an earlier call) it is NOT's operand, which the parser rejects too.
      if (!pendingNot) continue;
      error = `Nothing to search for in "${s.slice(u.start, u.end)}"`;
    } else if (u.kind === 'op') {
      if (u.op === 'NOT') {
        pendingNot = !pendingNot;
        continue;
      }
      if (u.op === 'AND' && chips.length === 0 && !pendingNot) {
        // A leading AND is harmless (e.g. `tag:x AND a`, where the filter was already extracted).
      } else if (pendingNot || chips.length === 0 || ops.length === chips.length)
        error = `Unexpected ${u.op}`;
      else ops.push(u.op);
    } else if (u.kind === 'stray') {
      error = 'Unmatched ")"';
    } else if (u.kind === 'bad') {
      error = '"-" can only negate a single word, phrase or tag (use NOT for groups)';
    } else if (u.kind === 'filter') {
      const trailing = chips.length > 0 && ops.length === chips.length;
      if (!u.hasValue) {
        error = `"${u.field}:" needs a value`;
      } else if (
        (trailing && ops[ops.length - 1] === 'OR') ||
        (next && next.kind === 'op' && next.op === 'OR')
      ) {
        error = `"${u.field}:" can't be combined with OR`;
      } else {
        // A NOT typed earlier (possibly in a previous call) negates the filter.
        const negated = pendingNot ? !u.minus : !!u.minus;
        const check = parseQuery(`${negated ? '-' : ''}${s.slice(u.fieldStart, u.end)}`, { mode });
        if (check.error) error = check.error;
        else {
          filterTokens.push({ field: u.field, negated, value: u.value });
          pendingNot = false;
          // Filters are always ANDed: an AND typed right before one belongs to it.
          if (trailing && ops[ops.length - 1] === 'AND') ops.pop();
        }
      }
    } else {
      const r = parseQuery(s.slice(u.start, u.end), { mode });
      if (r.error) error = r.error;
      else if (!r.ast) error = 'Nothing to search for';
      else {
        let node = r.ast;
        if (pendingNot) node = node.type === 'not' ? node.child : { type: 'not', child: node };
        if (chips.length > 0 && ops.length === chips.length - 1) ops.push('AND');
        chips.push(nodeToChip(node, { mode }));
        pendingNot = false;
      }
    }
    if (error) {
      stop = idx;
      break;
    }
  }

  return {
    chips,
    ops,
    pendingNot,
    filterTokens,
    error,
    remaining: stop < units.length ? s.slice(units[stop].start) : '',
  };
}

/**
 * Shows precedence grouping for a model with 2+ chips. A single chip is left alone so
 * that a typed group such as `(a OR b)` stays one group chip.
 */
function settle(model, opts, final) {
  let m = model;
  if (final) {
    m = {
      chips: model.chips,
      ops: model.ops.slice(0, Math.max(0, model.chips.length - 1)),
      pendingNot: false,
    };
  }
  if (m.chips.length < 2) return { model: m, error: null };
  const r = parseQuery(modelToText(m), optsOf(opts));
  if (r.error) return { model: null, error: r.error };
  return { model: withPending(m, astToModel(r.ast, opts)), error: null };
}

function processInput(model, pending, opts, final) {
  const text = typeof pending === 'string' ? pending : '';
  const fail = (error) => ({ model, filterTokens: [], remaining: text, error });

  const c = commitUnits(model, text, opts, final);
  if (final && c.error) return fail(c.error);

  const settled = settle({ chips: c.chips, ops: c.ops, pendingNot: c.pendingNot }, opts, final);
  if (settled.error) return fail(settled.error);

  return {
    model: settled.model,
    filterTokens: c.filterTokens,
    remaining: c.remaining,
    error: c.error,
  };
}

/** Called on every input change: commits whatever is complete and returns the rest as `remaining`. */
function applyInput(model, pending, opts) {
  return processInput(model, pending, opts, false);
}

/** Called on Enter: commits everything that is left. On error the model is returned unchanged. */
function finalizeInput(model, pending, opts) {
  const { model: next, filterTokens, error } = processInput(model, pending, opts, true);
  return { model: next, filterTokens, error };
}

module.exports = {
  emptyModel,
  astToModel,
  modelToText,
  modelToEditText,
  regroup,
  toggleOp,
  toggleNot,
  removeChip,
  addFilterToken,
  filtersToChips,
  removeFilterChip,
  applyInput,
  finalizeInput,
};
