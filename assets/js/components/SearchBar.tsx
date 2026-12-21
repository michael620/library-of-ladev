import { useRef, useState } from 'react';
import IconButton from '@mui/material/IconButton';
import Switch from '@mui/material/Switch';
import HelpIcon from '@mui/icons-material/Help';
import CloseIcon from '@mui/icons-material/Close';
import { router } from '@inertiajs/react';
import type { FormDataConvertible } from '@inertiajs/core';
import SettingsIcon from '@mui/icons-material/Settings';
import Popper from '@mui/material/Popper';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import FormControlLabel from '@mui/material/FormControlLabel';
import Typography from '@mui/material/Typography';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import SearchQueryInput, { type SearchQueryInputHandle } from '@/components/SearchQueryInput';
import FilterChipRow from '@/components/FilterChipRow';
import SearchFilterPopper from '@/components/SearchFilterPopper';
import HelpDialog from '@/components/HelpDialog';
import {
  addFilterToken,
  astToModel,
  emptyFilters,
  emptyModel,
  modelToText,
  parseQuery,
  removeFilterChip,
  searchModeOf,
  serializeQuery,
} from '@/utils/structuredSearch';
import type { FilterChip, FilterToken, Filters, SearchParams, TagsMap, TextModel } from '@/types';

export interface SearchBarProps {
  isLoading: boolean;
  setIsLoading: (next: boolean) => void;
  showFullSearchBar?: boolean;
  searchParams?: SearchParams;
  showTags: boolean;
  setShowTags: (next: boolean) => void;
  showMatchPreviews: boolean;
  setShowMatchPreviews: (next: boolean) => void;
  tags: TagsMap;
  isAdmin?: boolean;
}

interface InitialQuery {
  model: TextModel;
  filters: Filters;
  /** The raw query when it doesn't parse, so the user can fix it in the input. */
  rawText: string;
  error: string | null;
}

/** Splits the query from the server into text chips and filter chips. */
function initialQuery(searchParams: SearchParams | undefined): InitialQuery {
  const mode = searchModeOf(searchParams?.isFullTextSearch);
  const text = searchParams?.text ?? '';
  const parsed = parseQuery(text, { mode });
  if (parsed.error) {
    return { model: emptyModel(), filters: emptyFilters(), rawText: text, error: parsed.error };
  }
  return {
    model: astToModel(parsed.ast, { mode }),
    filters: parsed.filters,
    rawText: '',
    error: null,
  };
}

export default function SearchBar(props: SearchBarProps) {
  const {
    isLoading,
    setIsLoading,
    showFullSearchBar,
    showTags,
    setShowTags,
    showMatchPreviews,
    setShowMatchPreviews,
    isAdmin,
  } = props;
  const [initial] = useState<InitialQuery>(() => initialQuery(props.searchParams));
  const [isFullTextSearch, setIsFullTextSearch] = useState<boolean>(
    props.searchParams?.isFullTextSearch || false
  );
  const mode = searchModeOf(isFullTextSearch);
  const [isAscending, setIsAscending] = useState<boolean>(props.searchParams?.isAscending || false);
  const [model, setModel] = useState<TextModel>(initial.model);
  const [filters, setFiltersState] = useState<Filters>(initial.filters);
  // Filter tokens typed in the box and an Enter in the same event must see the same filters.
  const filtersRef = useRef<Filters>(initial.filters);
  const inputRef = useRef<SearchQueryInputHandle | null>(null);
  const [searchError, setSearchError] = useState<string | null>(initial.error);
  const [isHelpDialogOpen, setIsHelpDialogOpen] = useState<boolean>(false);
  const [filterAnchorEl, setFilterAnchorEl] = useState<HTMLElement | null>(null);
  const [filterFocusChip, setFilterFocusChip] = useState<FilterChip | null>(null);
  const [settingsAnchorEl, setSettingsAnchorEl] = useState<HTMLElement | null>(null);

  const setFilters = (next: Filters) => {
    filtersRef.current = next;
    setFiltersState(next);
  };

  const toggleSettings = (event: React.MouseEvent<HTMLElement>) => {
    setSettingsAnchorEl(settingsAnchorEl ? null : event.currentTarget);
  };
  const toggleHelpDialog = () => {
    setIsHelpDialogOpen(!isHelpDialogOpen);
  };
  const closeSettings = () => setSettingsAnchorEl(null);
  const closeFilterDialog = () => setFilterAnchorEl(null);
  const onPopperKeyDown = (closeHandler: () => void) => (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      closeHandler();
    }
  };

  const isSettingsOpen = Boolean(settingsAnchorEl);

  const onChangeFullTextSearch = (_event: React.SyntheticEvent, checked: boolean) => {
    // Keep the meaning of the chips: parse in the old mode, show them in the new one.
    const parsed = parseQuery(modelToText(model), { mode });
    if (!parsed.error) setModel(astToModel(parsed.ast, { mode: searchModeOf(checked) }));
    setIsFullTextSearch(checked);
  };
  const toggleShowTags = () => {
    localStorage.setItem('settings-showTags', String(!showTags));
    setShowTags(!showTags);
  };
  const toggleShowMatchPreviews = () => {
    localStorage.setItem('settings-showMatchPreviews', String(!showMatchPreviews));
    setShowMatchPreviews(!showMatchPreviews);
  };

  const runSearch = (m: TextModel, f: Filters) => {
    const parsed = parseQuery(modelToText(m), { mode });
    if (parsed.error) {
      setSearchError(parsed.error);
      return;
    }
    setIsHelpDialogOpen(false);
    setIsLoading(true);
    setSettingsAnchorEl(null);
    setFilterAnchorEl(null);
    const data: SearchParams = { text: serializeQuery({ ast: parsed.ast, filters: f }, { mode }) };
    if (isFullTextSearch) {
      data.isFullTextSearch = isFullTextSearch;
    }
    if (isAscending) {
      data.isAscending = true;
    }
    router.visit(isAdmin ? '/admin' : '/search', {
      data: data as Record<string, FormDataConvertible>,
    });
  };

  /** Folds filter tokens into `base`. Returns the first error; tokens that fail are skipped. */
  const foldTokens = (base: Filters, tokens: FilterToken[]) => {
    let next = base;
    let error: string | null = null;
    for (const token of tokens) {
      const result = addFilterToken(next, token);
      if ('error' in result) error = error || result.error;
      else next = result;
    }
    return { filters: next, error };
  };

  /** Folds filter tokens typed in the box into the filter row. Returns the first error. */
  const onFilterTokens = (tokens: FilterToken[]): string | null => {
    const { filters: next, error } = foldTokens(filtersRef.current, tokens);
    setFilters(next);
    return error;
  };

  /**
   * Runs a search started from the filter row or dialog. Text still being typed in the box is
   * committed first (as Enter would), so it isn't lost. `nextFilters` gets the current filters
   * (including tokens the flush just added) and returns the filters to search with.
   */
  const runFilterSearch = (nextFilters: (current: Filters, flushed: FilterToken[]) => Filters) => {
    const flushed = inputRef.current?.flush() ?? { model, ok: true, filterTokens: [] };
    const next = nextFilters(filtersRef.current, flushed.filterTokens);
    setFilters(next);
    if (!flushed.ok) {
      // The input shows the error; keep the typed text and don't search.
      setFilterAnchorEl(null);
      return;
    }
    runSearch(flushed.model, next);
  };

  const onEditFilter = (chip: FilterChip | null, anchorEl: HTMLElement) => {
    if (filterAnchorEl) {
      closeFilterDialog();
      return;
    }
    setFilterFocusChip(chip);
    setFilterAnchorEl(anchorEl);
  };
  // The dialog and Clear replace the filters, so tokens typed in the box are re-added on top.
  const onApplyFilters = (fromDialog: Filters) =>
    runFilterSearch((_current, flushed) => foldTokens(fromDialog, flushed).filters);
  const onRemoveFilter = (chip: FilterChip) =>
    runFilterSearch((current) => removeFilterChip(current, chip));
  const onClearFilters = () =>
    runFilterSearch((_current, flushed) => foldTokens(emptyFilters(), flushed).filters);

  return (
    <>
      <SearchQueryInput
        ref={inputRef}
        model={model}
        onModelChange={(m) => {
          setModel(m);
          setSearchError(null);
        }}
        onFilterTokens={onFilterTokens}
        mode={mode}
        onSubmit={(m) => runSearch(m, filtersRef.current)}
        isLoading={isLoading}
        showFullSearchBar={showFullSearchBar}
        initialInputValue={initial.rawText}
        error={searchError}
      />
      <Box
        display="flex"
        flexDirection="row"
        justifyContent="space-between"
        alignItems="flex-start"
        sx={{ gap: 1, px: { xs: 2, sm: 0 } }}
      >
        <FilterChipRow
          filters={filters}
          tags={props.tags}
          onRemove={onRemoveFilter}
          onEdit={onEditFilter}
          onClear={onClearFilters}
        />
        <Button
          variant="text"
          size="small"
          onClick={toggleSettings}
          endIcon={<SettingsIcon />}
          sx={{ flexShrink: 0 }}
        >
          Settings
        </Button>
      </Box>
      <Popper
        id={isSettingsOpen ? 'settings-popper' : undefined}
        open={isSettingsOpen}
        anchorEl={settingsAnchorEl}
        placement="bottom-end"
      >
        <ClickAwayListener onClickAway={closeSettings}>
          <Card onKeyDown={onPopperKeyDown(closeSettings)}>
            <CardContent>
              <Box display="flex" justifyContent="flex-end">
                <IconButton size="small" onClick={closeSettings} aria-label="Close">
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Box>
              <Box display="flex" flexDirection="column" justifyContent="start" sx={{ gap: 2 }}>
                <Box display="flex" flexDirection="row" justifyContent="start" alignItems="center">
                  <Typography>Help</Typography>
                  <IconButton onClick={toggleHelpDialog}>
                    <HelpIcon />
                  </IconButton>
                </Box>
                <Box display="flex" flexDirection="row" justifyContent="start">
                  <FormControlLabel
                    control={<Switch />}
                    checked={isFullTextSearch}
                    label={'Full Text Search'}
                    onChange={onChangeFullTextSearch}
                  />
                </Box>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="start"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <FormControlLabel
                    control={<Switch />}
                    checked={showTags}
                    label={'Show tags in search results'}
                    onChange={toggleShowTags}
                  />
                </Box>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="start"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <FormControlLabel
                    control={<Switch />}
                    checked={showMatchPreviews}
                    label={'Show match previews in list header'}
                    onChange={toggleShowMatchPreviews}
                  />
                </Box>
              </Box>
            </CardContent>
          </Card>
        </ClickAwayListener>
      </Popper>
      {filterAnchorEl ? (
        <SearchFilterPopper
          anchorEl={filterAnchorEl}
          filters={filters}
          focusChip={filterFocusChip}
          tags={props.tags}
          isAscending={isAscending}
          setIsAscending={setIsAscending}
          appliedIsAscending={Boolean(props.searchParams?.isAscending)}
          onApply={onApplyFilters}
          onClose={closeFilterDialog}
        />
      ) : null}
      <HelpDialog open={isHelpDialogOpen} onClose={toggleHelpDialog} />
    </>
  );
}
