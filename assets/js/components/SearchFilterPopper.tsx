import { useState } from 'react';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule';
import CloseIcon from '@mui/icons-material/Close';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import SortIcon from '@mui/icons-material/Sort';
import Popper from '@mui/material/Popper';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardActions from '@mui/material/CardActions';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import CustomAutocomplete from '@/components/CustomAutocomplete';
import dayjs, { type Dayjs } from 'dayjs';
import type { FilterChip, Filters, TagsMap } from '@/types';

const defaultMinDate = dayjs('2022-12-19');
const defaultMaxDate = dayjs();

/**
 * The pickers' range, widened to include dates that came from the query (e.g.
 * `date:..2030-01-01`), so those don't put a picker in error and block Apply.
 */
function dateBounds(dates: (string | null)[]): { minDate: Dayjs; maxDate: Dayjs } {
  let minDate = defaultMinDate;
  let maxDate = defaultMaxDate;
  for (const value of dates) {
    const d = value ? dayjs(value) : null;
    if (!d || !d.isValid()) continue;
    if (d.isBefore(minDate, 'day')) minDate = d;
    if (d.isAfter(maxDate, 'day')) maxDate = d;
  }
  return { minDate, maxDate };
}

/** The query syntax has no escapes, so a `"` can't be written inside a quoted filter value. */
const stripQuotes = (value: string): string => value.replace(/"/g, '').trim();

const sameList = (a: string[], b: string[]): boolean =>
  a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

export interface SearchFilterPopperProps {
  anchorEl: HTMLElement;
  filters: Filters;
  focusChip: FilterChip | null;
  tags: TagsMap;
  isAscending: boolean;
  onApply: (filters: Filters, isAscending: boolean, search: boolean) => void;
  onClose: () => void;
}

export default function SearchFilterPopper(props: SearchFilterPopperProps) {
  const { anchorEl, filters, focusChip, tags, onApply, onClose } = props;
  const [isAscending, setIsAscending] = useState<boolean>(props.isAscending);
  const [title, setTitle] = useState<string>(filters.title || '');
  const [startDate, setStartDate] = useState<Dayjs | null>(
    filters.startDate ? dayjs(filters.startDate) : null
  );
  const [endDate, setEndDate] = useState<Dayjs | null>(
    filters.endDate ? dayjs(filters.endDate) : null
  );
  const [includeTags, setIncludeTags] = useState<string[]>(filters.includeTags);
  const [excludeTags, setExcludeTags] = useState<string[]>(filters.excludeTags);
  // Fixed when the popper mounts, like the seeded form values.
  const [{ minDate, maxDate }] = useState(() => dateBounds([filters.startDate, filters.endDate]));
  const [startError, setStartError] = useState<boolean>(false);
  const [endError, setEndError] = useState<boolean>(false);

  const cleanTags = (list: string[]) => [...new Set(list.map(stripQuotes).filter(Boolean))];
  const staged = (): Filters => ({
    title: stripQuotes(title) || null,
    includeTags: cleanTags(includeTags),
    excludeTags: cleanTags(excludeTags),
    startDate: startDate ? startDate.format('YYYY-MM-DD') : null,
    endDate: endDate ? endDate.format('YYYY-MM-DD') : null,
  });

  const isDirty = (): boolean => {
    const next = staged();
    return (
      (next.title || '') !== (filters.title || '') ||
      (next.startDate || '') !== (filters.startDate || '') ||
      (next.endDate || '') !== (filters.endDate || '') ||
      !sameList(next.includeTags, filters.includeTags) ||
      !sameList(next.excludeTags, filters.excludeTags) ||
      isAscending !== props.isAscending
    );
  };

  const handleReset = () => {
    setTitle('');
    setStartDate(null);
    setEndDate(null);
    setIncludeTags([]);
    setExcludeTags([]);
    setIsAscending(false);
  };

  const focus = focusChip
    ? focusChip.field === 'tag'
      ? focusChip.negated
        ? 'exclude'
        : 'include'
      : focusChip.field
    : null;
  const hasInvalidDate = startError || endError;

  return (
    <Popper id="advanced-search-popper" open anchorEl={anchorEl} placement="bottom-start">
      <ClickAwayListener touchEvent={false} onClickAway={onClose}>
        <Card
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!hasInvalidDate) onApply(staged(), isAscending, false);
            }}
          >
            <CardContent>
              <Box display="flex" justifyContent="flex-end">
                <IconButton size="small" onClick={onClose} aria-label="Close">
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Box>
              <Box display="flex" flexDirection="column" justifyContent="start" sx={{ gap: 2 }}>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="space-between"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <TextField
                    fullWidth
                    label={'Title'}
                    autoFocus={focus === 'title'}
                    onChange={(event) => setTitle(event?.target?.value || '')}
                    value={title}
                    helperText={
                      title.includes('"') ? 'Double quotes (") will be removed' : undefined
                    }
                  />
                  <Box
                    display="flex"
                    flexDirection="row"
                    alignItems="center"
                    sx={{ gap: 1, flexShrink: 0 }}
                  >
                    <SortIcon fontSize="small" />
                    <Typography variant="body2">Sort:</Typography>
                    <ToggleButtonGroup
                      size="small"
                      exclusive
                      value={isAscending}
                      onChange={(_event, newValue) => {
                        if (newValue !== null) setIsAscending(newValue);
                      }}
                      aria-label="Sort order"
                    >
                      <ToggleButton value={false} aria-label="Newest first">
                        <ArrowDownwardIcon fontSize="small" sx={{ mr: 0.5 }} />
                        Newest
                      </ToggleButton>
                      <ToggleButton value={true} aria-label="Oldest first">
                        <ArrowUpwardIcon fontSize="small" sx={{ mr: 0.5 }} />
                        Oldest
                      </ToggleButton>
                    </ToggleButtonGroup>
                  </Box>
                </Box>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="start"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <DatePicker
                    label="From"
                    autoFocus={focus === 'date'}
                    minDate={minDate}
                    maxDate={endDate ?? maxDate}
                    views={['year', 'month', 'day']}
                    onError={(error) => setStartError(!!error)}
                    format="YYYY-MM-DD"
                    value={startDate}
                    onChange={(newValue) => setStartDate(newValue)}
                    slotProps={{ popper: { disablePortal: true } }}
                  />
                  <HorizontalRuleIcon />
                  <DatePicker
                    label="To"
                    minDate={startDate ?? minDate}
                    maxDate={maxDate}
                    views={['year', 'month', 'day']}
                    onError={(error) => setEndError(!!error)}
                    format="YYYY-MM-DD"
                    value={endDate}
                    onChange={(newValue) => setEndDate(newValue)}
                    slotProps={{ popper: { disablePortal: true } }}
                  />
                </Box>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="start"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <CustomAutocomplete
                    value={includeTags}
                    setValue={setIncludeTags}
                    label="Include Tags"
                    tags={tags}
                    autoFocus={focus === 'include'}
                  />
                </Box>
                <Box
                  display="flex"
                  flexDirection="row"
                  justifyContent="start"
                  alignItems="center"
                  sx={{ gap: 2 }}
                >
                  <CustomAutocomplete
                    value={excludeTags}
                    setValue={setExcludeTags}
                    label="Exclude Tags"
                    tags={tags}
                    autoFocus={focus === 'exclude'}
                  />
                </Box>
              </Box>
            </CardContent>
            <CardActions sx={{ justifyContent: 'end' }}>
              <Button type="button" onClick={handleReset}>
                Reset
              </Button>
              <Button
                type="submit"
                disabled={hasInvalidDate}
                variant="outlined"
                color="primary"
                sx={isDirty() ? undefined : { borderColor: 'transparent' }}
              >
                Apply
              </Button>
              <Button
                type="button"
                disabled={hasInvalidDate}
                variant="contained"
                color="primary"
                onClick={() => onApply(staged(), isAscending, true)}
              >
                Apply &amp; search
              </Button>
            </CardActions>
          </form>
        </Card>
      </ClickAwayListener>
    </Popper>
  );
}
