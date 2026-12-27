/** Types for the shared structured-search modules (`shared/searchQuery.js`, `shared/searchChips.js`). */

export type SearchMode = 'ilike' | 'fts';

export interface SearchModeOpts {
  mode: SearchMode;
}

export interface TermNode {
  type: 'term';
  value: string;
  phrase: boolean;
  exact: boolean;
}

export interface BoolNode {
  type: 'and' | 'or';
  children: QueryNode[];
}

export interface NotNode {
  type: 'not';
  child: QueryNode;
}

export type QueryNode = TermNode | BoolNode | NotNode;

export interface Filters {
  title: string | null;
  includeTags: string[];
  excludeTags: string[];
  startDate: string | null;
  endDate: string | null;
}

export interface ParseResult {
  ast: QueryNode | null;
  filters: Filters;
  error: string | null;
}

/** A text term or group inside the search box. `text` is canonical `serializeNode` output. */
export interface TextChip {
  text: string;
  negated: boolean;
  isGroup: boolean;
}

export type TextOp = 'AND' | 'OR';

/** `ops.length` is `chips.length - 1`, or `chips.length` when an operator is pending. */
export interface TextModel {
  chips: TextChip[];
  ops: TextOp[];
  pendingNot: boolean;
}

export type FilterField = 'title' | 'tag' | 'date';

export interface FilterToken {
  field: FilterField;
  negated: boolean;
  value: string;
}

export interface FilterChip {
  key: string;
  field: FilterField;
  negated: boolean;
  /** As typed after `field:`. */
  value: string;
  /** Shown on the chip, next to an icon for the field: a date range drops a shared year. */
  text: string;
}

export interface ApplyInputResult {
  model: TextModel;
  filterTokens: FilterToken[];
  remaining: string;
  error: string | null;
}

export type FinalizeInputResult = Omit<ApplyInputResult, 'remaining'>;
