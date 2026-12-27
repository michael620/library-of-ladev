import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import Chip from '@mui/material/Chip';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import { chipIconSx } from '@/components/FilterChipRow';
import type { TagsMap } from '@/types';

export interface CustomAutocompleteProps {
  value: string[];
  setValue: (next: string[]) => void;
  label: string;
  tags: TagsMap;
  autoFocus?: boolean;
}

const CustomAutocomplete = (props: CustomAutocompleteProps) => {
  const { value, setValue, label } = props;
  return (
    <Autocomplete
      fullWidth
      sx={{ maxWidth: 'md' }}
      multiple
      disableCloseOnSelect
      disablePortal
      value={value}
      onChange={(_event, newValue) => {
        setValue(newValue);
      }}
      id="tags"
      options={Object.keys(props.tags).sort((a, b) => {
        if (props.tags[a].order !== props.tags[b].order)
          return props.tags[a].order - props.tags[b].order;
        return a.localeCompare(b);
      })}
      getOptionLabel={(option) => option}
      groupBy={(option) => props.tags[option].text}
      renderTags={(v, getTagProps) =>
        v.map((option, index) => {
          // A tag typed as `tag:foo` may not exist in the tag map; render it as a plain chip.
          const descriptor = props.tags[option];
          return (
            <Chip
              {...getTagProps({ index })}
              key={option}
              icon={<LocalOfferOutlinedIcon />}
              label={option}
              size="small"
              color={descriptor?.color}
              sx={chipIconSx(false)}
            />
          );
        })
      }
      renderInput={(params) => <TextField {...params} label={label} autoFocus={props.autoFocus} />}
    />
  );
};

export default CustomAutocomplete;
