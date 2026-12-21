import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import { filtersToChips } from '@/utils/structuredSearch';
import type { FilterChip, Filters, TagsMap } from '@/types';

export interface FilterChipRowProps {
  filters: Filters;
  tags: TagsMap;
  onRemove: (chip: FilterChip) => void;
  /** `chip` is null for the "+ Filter" button. `anchorEl` is the clicked element. */
  onEdit: (chip: FilterChip | null, anchorEl: HTMLElement) => void;
  onClear: () => void;
}

/** The applied filters (always ANDed), shown as chips under the search box. */
export default function FilterChipRow(props: FilterChipRowProps) {
  const { filters, tags, onRemove, onEdit, onClear } = props;
  const theme = useTheme();
  const chips = filtersToChips(filters);

  const tagSx = (chip: FilterChip) => {
    const descriptor = chip.field === 'tag' ? tags[chip.value] : undefined;
    return descriptor
      ? { backgroundColor: theme.palette[descriptor.color][theme.palette.mode] }
      : undefined;
  };

  return (
    <Box display="flex" flexDirection="row" flexWrap="wrap" alignItems="center" sx={{ gap: 1 }}>
      {chips.map((chip) => (
        // The label may be shortened (e.g. the year dropped from a same-year date range),
        // so the tooltip always shows the full value.
        <Tooltip key={chip.key} title={`${chip.negated ? '-' : ''}${chip.field}: ${chip.value}`}>
          <Chip
            label={chip.label}
            size="small"
            onClick={(event) => onEdit(chip, event.currentTarget)}
            onDelete={() => onRemove(chip)}
            sx={tagSx(chip)}
          />
        </Tooltip>
      ))}
      <Button
        variant="text"
        size="small"
        startIcon={<AddIcon />}
        onClick={(event) => onEdit(null, event.currentTarget)}
      >
        Filter
      </Button>
      {chips.length ? (
        <Button variant="text" size="small" color="inherit" onClick={onClear}>
          Clear filters
        </Button>
      ) : null}
    </Box>
  );
}
