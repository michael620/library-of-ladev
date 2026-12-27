/**
 * Typed client entry point for the shared structured-search modules. The shared files are
 * plain CommonJS (no JSDoc types), so their signatures are declared here once.
 */
import {
  parseQuery as parseQueryJs,
  serializeNode as serializeNodeJs,
  serializeQuery as serializeQueryJs,
  emptyFilters as emptyFiltersJs,
} from '../../../shared/searchQuery';
import {
  emptyModel as emptyModelJs,
  astToModel as astToModelJs,
  modelToText as modelToTextJs,
  modelToEditText as modelToEditTextJs,
  applyInput as applyInputJs,
  finalizeInput as finalizeInputJs,
  toggleOp as toggleOpJs,
  toggleNot as toggleNotJs,
  removeChip as removeChipJs,
  addFilterToken as addFilterTokenJs,
  filtersToChips as filtersToChipsJs,
  removeFilterChip as removeFilterChipJs,
} from '../../../shared/searchChips';
import type {
  ApplyInputResult,
  FilterChip,
  FilterToken,
  Filters,
  FinalizeInputResult,
  ParseResult,
  QueryNode,
  SearchMode,
  SearchModeOpts,
  TextModel,
} from '@/types';

export const parseQuery = parseQueryJs as (str: string, opts?: SearchModeOpts) => ParseResult;
export const serializeNode = serializeNodeJs as (node: QueryNode, opts?: SearchModeOpts) => string;
export const serializeQuery = serializeQueryJs as (
  query: { ast: QueryNode | null; filters: Filters },
  opts?: SearchModeOpts
) => string;
export const emptyFilters = emptyFiltersJs as () => Filters;

export const emptyModel = emptyModelJs as () => TextModel;
export const astToModel = astToModelJs as (
  ast: QueryNode | null,
  opts?: SearchModeOpts
) => TextModel;
export const modelToText = modelToTextJs as (model: TextModel) => string;
export const modelToEditText = modelToEditTextJs as (model: TextModel) => string;
export const applyInput = applyInputJs as (
  model: TextModel,
  pending: string,
  opts?: SearchModeOpts
) => ApplyInputResult;
export const finalizeInput = finalizeInputJs as (
  model: TextModel,
  pending: string,
  opts?: SearchModeOpts
) => FinalizeInputResult;
export const toggleOp = toggleOpJs as (
  model: TextModel,
  index: number,
  opts?: SearchModeOpts
) => TextModel;
export const toggleNot = toggleNotJs as (
  model: TextModel,
  index: number,
  opts?: SearchModeOpts
) => TextModel;
export const removeChip = removeChipJs as (
  model: TextModel,
  index: number,
  opts?: SearchModeOpts
) => TextModel;
export const addFilterToken = addFilterTokenJs as (
  filters: Filters,
  token: FilterToken
) => Filters | { error: string };
export const filtersToChips = filtersToChipsJs as (filters: Filters) => FilterChip[];
export const removeFilterChip = removeFilterChipJs as (
  filters: Filters,
  chip: FilterChip
) => Filters;

export const searchModeOf = (isFullTextSearch?: boolean): SearchMode =>
  isFullTextSearch ? 'fts' : 'ilike';

/**
 * The text part of a canonical query (filters dropped), or '' when the query has no text terms
 * or doesn't parse. Use this wherever "a text search happened" matters.
 */
export function textPartOf(query: string | undefined, mode: SearchMode): string {
  const { ast } = parseQuery(query ?? '', { mode });
  return ast ? serializeNode(ast, { mode }) : '';
}
