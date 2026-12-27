import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Snackbar from '@mui/material/Snackbar';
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
  filtersToChips,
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
  onDirtyChange?: (isDirty: boolean) => void;
}

export interface SearchBarHandle {
  addTagFilter: (tag: string, exclude: boolean) => void;
  /** Sets one end of the date range: on or after `date`, or on or before it. */
  addDateFilter: (date: string, onOrBefore: boolean) => void;
}

interface InitialQuery {
  model: TextModel;
  filters: Filters;
  /** The raw query when it doesn't parse, so the user can fix it in the input. */
  rawText: string;
  error: string | null;
  isFullTextSearch: boolean;
  isAscending: boolean;
}

/**
 * A comparable key for a query, or null when the text doesn't parse. Tag order doesn't change
 * the results, so it doesn't change the key.
 */
function queryKey(
  model: TextModel,
  filters: Filters,
  isFullTextSearch: boolean,
  isAscending: boolean
): string | null {
  const mode = searchModeOf(isFullTextSearch);
  const parsed = parseQuery(modelToText(model), { mode });
  if (parsed.error) return null;
  const sorted: Filters = {
    ...filters,
    includeTags: [...filters.includeTags].sort(),
    excludeTags: [...filters.excludeTags].sort(),
  };
  return JSON.stringify([
    serializeQuery({ ast: parsed.ast, filters: sorted }, { mode }),
    isFullTextSearch,
    isAscending,
  ]);
}

/** Splits the query from the server into text chips and filter chips. */
function initialQuery(searchParams: SearchParams | undefined): InitialQuery {
  const mode = searchModeOf(searchParams?.isFullTextSearch);
  const text = searchParams?.text ?? '';
  const parsed = parseQuery(text, { mode });
  const isFullTextSearch = !!searchParams?.isFullTextSearch;
  const isAscending = !!searchParams?.isAscending;
  if (parsed.error) {
    return {
      model: emptyModel(),
      filters: emptyFilters(),
      rawText: text,
      error: parsed.error,
      isFullTextSearch,
      isAscending,
    };
  }
  return {
    model: astToModel(parsed.ast, { mode }),
    filters: parsed.filters,
    rawText: '',
    error: null,
    isFullTextSearch,
    isAscending,
  };
}

const SearchBar = forwardRef<SearchBarHandle, SearchBarProps>(function SearchBar(props, ref) {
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
  const [appliedKey] = useState<string | null>(() =>
    initial.error
      ? null
      : queryKey(initial.model, initial.filters, initial.isFullTextSearch, initial.isAscending)
  );
  // Everything below is the draft: edits change it, and only a search applies it.
  const [isFullTextSearch, setIsFullTextSearch] = useState<boolean>(initial.isFullTextSearch);
  const mode = searchModeOf(isFullTextSearch);
  const [isAscending, setIsAscending] = useState<boolean>(initial.isAscending);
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
  const [pendingInput, setPendingInput] = useState<string>(initial.rawText);
  const onInputValueChange = useCallback((value: string) => setPendingInput(value), []);
  const [tagNotice, setTagNotice] = useState<string | null>(null);

  const draftKey = queryKey(model, filters, isFullTextSearch, isAscending);
  // Text still being typed counts too
  const isDirty = draftKey === null || draftKey !== appliedKey || pendingInput.trim() !== '';
  const { onDirtyChange } = props;
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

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

  const runSearch = (m: TextModel, f: Filters, asc: boolean = isAscending) => {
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
    if (asc) {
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

  /** Searches with the draft. Text still being typed is committed first, as Enter would. */
  const searchDraft = (asc: boolean = isAscending) => {
    setTagNotice(null);
    const flushed = inputRef.current?.flush() ?? { model, ok: true, filterTokens: [] };
    // The input shows the error, if any; keep the typed text and don't search.
    if (flushed.ok) runSearch(flushed.model, filtersRef.current, asc);
  };

  const onEditFilter = (chip: FilterChip | null, anchorEl: HTMLElement) => {
    if (filterAnchorEl) {
      closeFilterDialog();
      return;
    }
    setFilterFocusChip(chip);
    setFilterAnchorEl(anchorEl);
  };
  // These only change the draft. Text typed in the box stays there until Enter or search.
  const onApplyFilters = (fromDialog: Filters, nextIsAscending: boolean, search: boolean) => {
    setFilters(fromDialog);
    setIsAscending(nextIsAscending);
    closeFilterDialog();
    if (search) searchDraft(nextIsAscending);
  };
  const onRemoveFilter = (chip: FilterChip) =>
    setFilters(removeFilterChip(filtersRef.current, chip));
  const onClearFilters = () => setFilters(emptyFilters());

  useImperativeHandle(ref, () => ({
    addTagFilter: (tag: string, exclude: boolean) => {
      const current = filtersRef.current;
      const label = `${exclude ? '-' : ''}tag: ${tag}`;
      if ((exclude ? current.excludeTags : current.includeTags).includes(tag)) {
        setTagNotice(`Already filtering by ${label}`);
        return;
      }
      const base: Filters = {
        ...current,
        includeTags: current.includeTags.filter((t) => t !== tag),
        excludeTags: current.excludeTags.filter((t) => t !== tag),
      };
      setFilters(foldTokens(base, [{ field: 'tag', negated: exclude, value: tag }]).filters);
      setTagNotice(`Added filter ${label}`);
    },
    addDateFilter: (date: string, onOrBefore: boolean) => {
      const current = filtersRef.current;
      const dateLabel = (f: Filters) =>
        `date: ${filtersToChips(f).find((c) => c.field === 'date')?.value}`;
      if ((onOrBefore ? current.endDate : current.startDate) === date) {
        setTagNotice(`Already filtering by ${dateLabel(current)}`);
        return;
      }
      // The other end stays, so a click and a Shift-click make a range. If it would leave the
      // range empty, it goes instead.
      const next: Filters = onOrBefore
        ? {
            ...current,
            endDate: date,
            startDate: current.startDate && current.startDate > date ? null : current.startDate,
          }
        : {
            ...current,
            startDate: date,
            endDate: current.endDate && current.endDate < date ? null : current.endDate,
          };
      setFilters(next);
      setTagNotice(
        `${current.startDate || current.endDate ? 'Changed filter to' : 'Added filter'} ${dateLabel(
          next
        )}`
      );
    },
  }));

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
        isDirty={isDirty}
        onInputValueChange={onInputValueChange}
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
        <Box display="flex" flexDirection="row" sx={{ gap: 1, flexShrink: 0 }}>
          <Button variant="text" size="small" onClick={toggleSettings} endIcon={<SettingsIcon />}>
            Settings
          </Button>
        </Box>
      </Box>
      <Popper
        id={isSettingsOpen ? 'settings-popper' : undefined}
        open={isSettingsOpen}
        anchorEl={settingsAnchorEl}
        placement="bottom-end"
      >
        <ClickAwayListener touchEvent={false} onClickAway={closeSettings}>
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
                    label={'Always show tags in list header'}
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
          onApply={onApplyFilters}
          onClose={closeFilterDialog}
        />
      ) : null}
      <HelpDialog open={isHelpDialogOpen} onClose={toggleHelpDialog} />
      <Snackbar
        open={tagNotice !== null}
        autoHideDuration={6000}
        onClose={(_event, reason) => {
          if (reason !== 'clickaway') setTagNotice(null);
        }}
        message={tagNotice}
        action={
          isDirty ? (
            <Button color="primary" size="small" onClick={() => searchDraft()} disabled={isLoading}>
              Search
            </Button>
          ) : null
        }
      />
    </>
  );
});

export default SearchBar;
