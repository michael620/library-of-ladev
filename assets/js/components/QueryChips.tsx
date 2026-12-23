import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import { OpLabel, opLabelSx } from '@/components/SearchQueryInput';
import { filterChipSx } from '@/components/FilterChipRow';
import { astToModel, filtersToChips, parseQuery, searchModeOf } from '@/utils/structuredSearch';
import type { SearchParams, TagsMap } from '@/types';

export interface QueryChipsProps {
  params: SearchParams | undefined;
  tags: TagsMap;
  compact?: boolean;
}

/**
 * A read-only view of a query
 */
export default function QueryChips(props: QueryChipsProps) {
  const { params, tags, compact } = props;
  const theme = useTheme();
  const mode = searchModeOf(params?.isFullTextSearch);
  const parsed = parseQuery(params?.text ?? '', { mode });
  const model = parsed.error ? null : astToModel(parsed.ast, { mode });
  const filterChips = parsed.error ? [] : filtersToChips(parsed.filters);

  return (
    <Box
      display="flex"
      flexDirection={compact ? 'row' : 'column'}
      flexWrap={compact ? 'wrap' : undefined}
      alignItems={compact ? 'center' : undefined}
      sx={{ gap: compact ? 0.5 : 1 }}
    >
      {parsed.error ? (
        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
          {params?.text}
        </Typography>
      ) : null}
      {model && model.chips.length ? (
        <Box display="flex" flexWrap="wrap" alignItems="center" sx={{ rowGap: 0.5 }}>
          {model.chips.map((chip, index) => (
            <Box key={index} component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
              {index > 0 && model.ops[index - 1] ? <OpLabel label={model.ops[index - 1]} /> : null}
              <Chip
                variant="outlined"
                size="small"
                sx={{ m: 0.25 }}
                label={
                  <>
                    {chip.negated ? (
                      <Box component="span" sx={{ ...opLabelSx, pl: 0 }}>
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
          ))}
        </Box>
      ) : null}
      {filterChips.length ? (
        <Box display="flex" flexWrap="wrap" sx={{ gap: 0.5 }}>
          {filterChips.map((chip) => (
            <Chip
              key={chip.key}
              label={chip.label}
              size="small"
              sx={filterChipSx(theme, tags, chip)}
            />
          ))}
        </Box>
      ) : null}
      {!compact && !parsed.error && !model?.chips.length && !filterChips.length ? (
        <Typography variant="body2" color="text.secondary">
          All videos
        </Typography>
      ) : null}
      {compact ? null : (
        <Box
          display="flex"
          alignItems="center"
          sx={{ gap: 0.5, color: 'text.secondary', typography: 'caption' }}
        >
          {params?.isAscending ? (
            <ArrowUpwardIcon sx={{ fontSize: 14 }} />
          ) : (
            <ArrowDownwardIcon sx={{ fontSize: 14 }} />
          )}
          {params?.isAscending ? 'Oldest first' : 'Newest first'}
          {params?.isFullTextSearch ? ' · Full text search' : null}
        </Box>
      )}
    </Box>
  );
}
