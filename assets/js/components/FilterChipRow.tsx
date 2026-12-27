import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import AddIcon from '@mui/icons-material/Add';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import TitleIcon from '@mui/icons-material/Title';
import { filtersToChips } from '@/utils/structuredSearch';
import type { FilterChip, FilterField, Filters, TagsMap } from '@/types';

export const FILTER_FIELD_ICONS: Record<FilterField, typeof TitleIcon> = {
  title: TitleIcon,
  tag: LocalOfferOutlinedIcon,
  date: CalendarTodayOutlinedIcon,
};

/**
 * A chip's icon takes the label colour. The border of an outlined chip leaves less room than a
 * filled one has, so its icon is smaller and inset to look the same.
 */
export const chipIconSx = (outlined: boolean) => ({
  '& .MuiChip-icon': {
    color: 'inherit',
    ...(outlined ? { fontSize: 16, marginLeft: '4px' } : {}),
  },
});

export interface FilterChipViewProps {
  chip: Pick<FilterChip, 'field' | 'value' | 'negated' | 'text'>;
  tags: TagsMap;
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDelete?: () => void;
}

/**
 * A filter as a chip: an icon for the field instead of the `field:` prefix. The tooltip, which
 * is also the accessible name, keeps the plain-text form so it matches what's typed in the box.
 */
export function FilterChipView({ chip, tags, onClick, onDelete }: FilterChipViewProps) {
  const Icon = FILTER_FIELD_ICONS[chip.field];
  const descriptor = chip.field === 'tag' ? tags[chip.value] : undefined;
  return (
    <Tooltip title={`${chip.negated ? '-' : ''}${chip.field}: ${chip.value}`}>
      <Chip
        icon={<Icon />}
        label={chip.text}
        size="small"
        variant={chip.negated ? 'outlined' : 'filled'}
        color={descriptor?.color}
        onClick={onClick}
        onDelete={onDelete}
        sx={{
          ...chipIconSx(chip.negated),
          ...(chip.negated ? { '& .MuiChip-label': { textDecoration: 'line-through' } } : {}),
        }}
      />
    </Tooltip>
  );
}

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
  const chips = filtersToChips(filters);

  return (
    <Box display="flex" flexDirection="row" flexWrap="wrap" alignItems="center" sx={{ gap: 1 }}>
      {chips.map((chip) => (
        <FilterChipView
          key={chip.key}
          chip={chip}
          tags={tags}
          onClick={(event) => onEdit(chip, event.currentTarget)}
          onDelete={() => onRemove(chip)}
        />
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
