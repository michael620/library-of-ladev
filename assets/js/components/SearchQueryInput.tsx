import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import FormControl from '@mui/material/FormControl';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SendIcon from '@mui/icons-material/Send';
import SearchIcon from '@mui/icons-material/Search';
import {
  applyInput,
  finalizeInput,
  removeChip,
  toggleNot,
  toggleOp,
} from '@/utils/structuredSearch';
import type { FilterToken, SearchMode, TextChip, TextModel } from '@/types';

export interface SearchQueryInputProps {
  model: TextModel;
  onModelChange: (m: TextModel) => void;
  /** Filter tokens typed in the box. Returns an error message if one of them can't be applied. */
  onFilterTokens: (tokens: FilterToken[]) => string | null | void;
  mode: SearchMode;
  onSubmit: (m: TextModel) => void;
  disabled?: boolean;
  isLoading?: boolean;
  showFullSearchBar?: boolean;
  /** Text to start with in the input (e.g. a query from the URL that didn't parse). */
  initialInputValue?: string;
  /** An error from outside the input (e.g. an invalid query on submit). */
  error?: string | null;
  isDirty?: boolean;
  /** Called with the text typed but not yet turned into chips. */
  onInputValueChange?: (value: string) => void;
}

export interface FlushResult {
  /** The model with the pending input text committed (or the partly committed model on error). */
  model: TextModel;
  /** False when the text has an error; the error is shown and the search should be blocked. */
  ok: boolean;
  /** Filter tokens committed by the flush (already passed to `onFilterTokens`). */
  filterTokens: FilterToken[];
}

export interface SearchQueryInputHandle {
  /** Commits the pending input text like Enter does, without submitting. */
  flush: () => FlushResult;
}

export const opLabelSx = {
  px: 0.5,
  fontWeight: 600,
  fontSize: '0.75rem',
  color: 'text.secondary',
  userSelect: 'none',
} as const;

export function OpLabel(props: { label: string; onClick?: () => void }) {
  const { label, onClick } = props;
  return (
    <Typography
      component={onClick ? 'button' : 'span'}
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={onClick ? 'Toggle AND / OR' : undefined}
      sx={{
        ...opLabelSx,
        ...(onClick
          ? {
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              borderRadius: 1,
              '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
            }
          : {}),
      }}
    >
      {label}
    </Typography>
  );
}

const SearchQueryInput = forwardRef<SearchQueryInputHandle, SearchQueryInputProps>(
  function SearchQueryInput(props, ref) {
    const { model, onModelChange, onFilterTokens, mode, disabled, isLoading, showFullSearchBar } =
      props;
    const [inputValue, setInputValue] = useState<string>(props.initialInputValue ?? '');
    const [error, setError] = useState<string | null>(null);
    const { onInputValueChange } = props;
    useEffect(() => {
      onInputValueChange?.(inputValue);
    }, [inputValue, onInputValueChange]);
    const inputRef = useRef<HTMLInputElement | null>(null);
    // True while an IME composition is in progress: the input text is not final yet.
    const composingRef = useRef(false);
    const opts = { mode };

    const pushTokens = (tokens: FilterToken[]): string | null =>
      tokens.length ? onFilterTokens(tokens) || null : null;

    /** Commits the complete parts of `text`; with `final`, commits everything (Enter, paste). */
    const processText = (text: string, final: boolean): FlushResult => {
      const partial = applyInput(model, text, opts);
      if (!final) {
        const tokenError = pushTokens(partial.filterTokens);
        onModelChange(partial.model);
        setInputValue(partial.remaining);
        setError(partial.error || tokenError);
        return {
          model: partial.model,
          ok: !partial.error && !tokenError,
          filterTokens: partial.filterTokens,
        };
      }
      const done = finalizeInput(partial.model, partial.remaining, opts);
      if (partial.error || done.error) {
        // Keep the uncommitted text so the user can fix it; block submit.
        const tokenError = pushTokens(partial.filterTokens);
        onModelChange(partial.model);
        setInputValue(partial.remaining);
        setError(partial.error || done.error || tokenError);
        return { model: partial.model, ok: false, filterTokens: partial.filterTokens };
      }
      const filterTokens = [...partial.filterTokens, ...done.filterTokens];
      const tokenError = pushTokens(filterTokens);
      onModelChange(done.model);
      setInputValue('');
      setError(tokenError);
      return { model: done.model, ok: !tokenError, filterTokens };
    };

    useImperativeHandle(ref, () => ({ flush: () => processText(inputValue, true) }));

    const submit = () => {
      if (disabled || isLoading) return;
      const { model: next, ok } = processText(inputValue, true);
      if (ok) props.onSubmit(next);
    };

    const editChip = (index: number) => {
      const chip = model.chips[index];
      const text = `${chip.negated ? 'NOT ' : ''}${chip.text}`;
      onModelChange(removeChip(model, index, opts));
      setInputValue(inputValue.trim() ? `${text} ${inputValue}` : text);
      setError(null);
      inputRef.current?.focus();
    };

    const hasTrailingOp = model.chips.length > 0 && model.ops.length === model.chips.length;

    const onKeyDown = (
      event: React.KeyboardEvent<HTMLDivElement> & { defaultMuiPrevented?: boolean }
    ) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        // The IME owns this key (e.g. Enter confirming a candidate): don't submit or edit chips.
        event.defaultMuiPrevented = true;
        return;
      }
      if (event.target !== inputRef.current) {
        // A key on an AND/OR label, NOT button or chip bubbled up: let that element handle it
        // (Enter activates a button), and keep Autocomplete from treating Enter as "create option".
        if (event.key === 'Enter') event.defaultMuiPrevented = true;
        return;
      }
      if (event.key === 'Enter') {
        event.defaultMuiPrevented = true;
        event.preventDefault();
        submit();
      } else if (
        event.key === 'Backspace' &&
        inputValue === '' &&
        (model.pendingNot || hasTrailingOp)
      ) {
        // Remove the pending NOT / operator before the last chip.
        event.defaultMuiPrevented = true;
        onModelChange(
          model.pendingNot
            ? { ...model, pendingNot: false }
            : { ...model, ops: model.ops.slice(0, -1) }
        );
      }
    };

    const onCompositionStart = () => {
      composingRef.current = true;
    };

    const onCompositionEnd = (event: React.CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      // Input changes were only stored while composing; apply the typing rules once now.
      processText(event.currentTarget.value, false);
    };

    const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = event.clipboardData.getData('text');
      const target = event.currentTarget;
      const start = target.selectionStart ?? inputValue.length;
      const end = target.selectionEnd ?? inputValue.length;
      const isWholeInput = start === 0 && end === inputValue.length;
      if (!/[\r\n]/.test(pasted) && !isWholeInput) return; // normal typing rules via onInputChange
      event.preventDefault();
      const text =
        inputValue.slice(0, start) + pasted.replace(/[\r\n]+/g, ' ') + inputValue.slice(end);
      processText(text, true);
    };

    const pendingLabels = (
      <>
        {hasTrailingOp ? <OpLabel label={model.ops[model.ops.length - 1]} /> : null}
        {model.pendingNot ? <OpLabel label="NOT" /> : null}
      </>
    );

    const shownError = error || props.error || null;

    return (
      <Box padding={{ xs: '1rem', sm: 'unset' }}>
        <FormControl fullWidth={showFullSearchBar} style={{ flexDirection: 'row' }}>
          <Autocomplete<TextChip | string, true, false, true>
            multiple
            freeSolo
            fullWidth={showFullSearchBar}
            size={showFullSearchBar ? 'medium' : 'small'}
            options={[]}
            value={model.chips}
            inputValue={inputValue}
            disabled={disabled || isLoading}
            getOptionLabel={(option) => (typeof option === 'string' ? option : option.text)}
            onInputChange={(_event, newInput, reason) => {
              if (reason !== 'input') {
                if (reason === 'clear') setInputValue('');
              } else if (composingRef.current) {
                // Mid-composition text isn't final: just store it (see onCompositionEnd).
                setInputValue(newInput);
              } else processText(newInput, false);
            }}
            onChange={(_event, _newValue, reason, details) => {
              if (reason === 'removeOption' && details) {
                const index = model.chips.indexOf(details.option as TextChip);
                if (index >= 0) onModelChange(removeChip(model, index, opts));
              } else if (reason === 'clear') {
                onModelChange({ chips: [], ops: [], pendingNot: false });
                setInputValue('');
                setError(null);
              }
            }}
            onKeyDown={onKeyDown}
            renderTags={(chips, getTagProps) =>
              chips.map((option, index) => {
                const chip = option as TextChip;
                const { key, ...tagProps } = getTagProps({ index });
                return (
                  <Box
                    component="span"
                    key={key}
                    sx={{ display: 'inline-flex', alignItems: 'center' }}
                  >
                    {index > 0 && model.ops[index - 1] ? (
                      <OpLabel
                        label={model.ops[index - 1]}
                        onClick={() => onModelChange(toggleOp(model, index - 1, opts))}
                      />
                    ) : null}
                    <Chip
                      {...tagProps}
                      variant="outlined"
                      size="small"
                      onClick={() => editChip(index)}
                      title="Click to edit"
                      label={
                        <>
                          {chip.negated ? (
                            <Box
                              component="button"
                              type="button"
                              title="Remove NOT"
                              aria-label={`Remove NOT from ${chip.text}`}
                              onClick={(e: React.MouseEvent) => {
                                // Don't also trigger the chip's click-to-edit.
                                e.stopPropagation();
                                onModelChange(toggleNot(model, index, opts));
                              }}
                              sx={{
                                ...opLabelSx,
                                pl: 0,
                                border: 'none',
                                background: 'none',
                                font: 'inherit',
                                fontWeight: 600,
                                fontSize: '0.75rem',
                                cursor: 'pointer',
                                borderRadius: 1,
                                '&:hover': { color: 'text.primary' },
                              }}
                            >
                              NOT
                            </Box>
                          ) : null}
                          <Box
                            component="span"
                            sx={chip.isGroup ? { fontFamily: 'monospace' } : undefined}
                          >
                            {chip.text}
                          </Box>
                        </>
                      }
                    />
                  </Box>
                );
              })
            }
            renderInput={(params) => (
              <TextField
                {...params}
                variant="outlined"
                error={!!shownError}
                helperText={shownError || undefined}
                inputRef={inputRef}
                slotProps={{
                  input: {
                    ...params.InputProps,
                    startAdornment: (
                      <>
                        <InputAdornment position="start">
                          <SearchIcon />
                        </InputAdornment>
                        {params.InputProps.startAdornment}
                        {pendingLabels}
                      </>
                    ),
                  },
                  htmlInput: {
                    ...params.inputProps,
                    'aria-label': 'Search',
                    onPaste,
                    onCompositionStart,
                    onCompositionEnd,
                  },
                }}
              />
            )}
          />
          {showFullSearchBar ? (
            <IconButton
              aria-label={props.isDirty ? 'Search (query changed)' : 'search'}
              title={props.isDirty ? 'Update results' : 'Search'}
              onClick={submit}
              disabled={disabled || isLoading}
              color={props.isDirty ? 'primary' : 'default'}
              sx={{ alignSelf: 'flex-start', mt: 1 }}
            >
              <SendIcon />
            </IconButton>
          ) : (
            ''
          )}
        </FormControl>
        <LinearProgress sx={{ visibility: isLoading ? 'visible' : 'hidden' }} />
      </Box>
    );
  }
);

export default SearchQueryInput;
