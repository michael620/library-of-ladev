import type { ReactNode } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import QueryChips from '@/components/QueryChips';
import { FilterChipView } from '@/components/FilterChipRow';

export interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

interface SyntaxRowProps {
  query?: string;
  literal?: string;
  /** A date filter value, e.g. `>=YYYY-MM-DD`: placeholders don't parse as a query. */
  dateFilter?: string;
  fts?: boolean;
  /** Also show `query` as typed: filter chips show an icon instead of their `field:` syntax. */
  showTyped?: boolean;
  children: ReactNode;
}

const NO_TAGS = {};

function SyntaxRow({ query, literal, dateFilter, fts, showTyped, children }: SyntaxRowProps) {
  return (
    <Box
      sx={{
        display: { xs: 'block', sm: 'contents' },
        py: 1,
        '& + &': { borderTop: 1, borderColor: 'divider' },
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        {dateFilter !== undefined ? (
          <TypedExample text={`date:${dateFilter}`}>
            <FilterChipView
              chip={{ field: 'date', negated: false, value: dateFilter, text: dateFilter }}
              tags={NO_TAGS}
            />
          </TypedExample>
        ) : query !== undefined && showTyped ? (
          <TypedExample text={query}>
            <QueryChips compact params={{ text: query, isFullTextSearch: fts }} tags={NO_TAGS} />
          </TypedExample>
        ) : query !== undefined ? (
          <QueryChips compact params={{ text: query, isFullTextSearch: fts }} tags={NO_TAGS} />
        ) : (
          <Code>{literal}</Code>
        )}
      </Box>
      <Typography variant="body1" sx={{ pt: { xs: 0.5, sm: 0.25 } }}>
        {children}
      </Typography>
    </Box>
  );
}

function TypedExample({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Box display="flex" alignItems="center" flexWrap="wrap" sx={{ gap: 1 }}>
      <Code>{text}</Code>
      {children}
    </Box>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <Box component="code" sx={{ fontFamily: 'monospace', fontWeight: 'bold' }}>
      {children}
    </Box>
  );
}

function SyntaxTable({
  children,
  headers = ['Example', 'Meaning'],
}: {
  children: ReactNode;
  headers?: [string, string];
}) {
  const header = { display: { xs: 'none', sm: 'block' }, color: 'text.secondary' };
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: 'max-content 1fr' },
        columnGap: 3,
        rowGap: { xs: 0, sm: 0.75 },
        alignItems: 'start',
        my: 1,
      }}
    >
      <Typography variant="caption" sx={header}>
        {headers[0]}
      </Typography>
      <Typography variant="caption" sx={header}>
        {headers[1]}
      </Typography>
      {children}
    </Box>
  );
}

export default function HelpDialog({ open, onClose }: HelpDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle variant="h5">Help</DialogTitle>
      <DialogContent>
        <Typography variant="h6">Default search</Typography>
        <Typography variant="body1">
          Returns results for the searched phrase along with its timestamp.
          <br />
          Fuzzy matching has the following behavior: (For exact matching, use quotes)
        </Typography>
        <Typography variant="body1" component="ul" sx={{ my: 0.5, pl: 3 }}>
          <li>Case-insensitive</li>
          <li>Punctuation and apostrophes are ignored</li>
          <li>
            Common contractions match either way (e.g. <i>what is</i> also finds <i>what&apos;s</i>,
            and <i>dont</i> also finds <i>do not</i>)
          </li>
          <li>
            Common numbers match either way (e.g. <i>top 10</i> also finds <i>top ten</i>,{' '}
            <i>10th</i> also finds <i>tenth</i>)
          </li>
        </Typography>
        <Typography variant="body1">
          <b>Note</b>: You may not find a phrase if it spans across multiple sentences.
          <br />
          <br />
        </Typography>
        <Typography variant="h6">Search syntax</Typography>
        <Typography variant="body1">
          Terms display as editable chips in the search box. Use the <Code>{'</>'}</Code> button to
          display as plain text.
        </Typography>
        <SyntaxTable>
          <SyntaxRow query="a b">Words without AND/OR between them are one phrase</SyntaxRow>
          <SyntaxRow query="a AND b">Result will contain both a and b (in any order)</SyntaxRow>
          <SyntaxRow query="a OR b">Result will contain a or b</SyntaxRow>
          <SyntaxRow query="NOT a">
            Exclude a. Typing <Code>-a</Code> works too
          </SyntaxRow>
          <SyntaxRow query="(a OR b) NOT c">
            Brackets group terms into one chip. Without brackets order of operations is NOT, then
            AND, then OR.
          </SyntaxRow>
          <SyntaxRow query="?er?er">
            <b>?</b> is a wildcard that matches one character, so <Code>?er?er</Code> will match
            both cerber and server.
          </SyntaxRow>
          <SyntaxRow query="n*ro">
            <b>*</b> is a wildcard that matches zero or more characters, so <Code>n*ro</Code> will
            match both neuro and nuero.
          </SyntaxRow>
          <SyntaxRow query={'"a, b?"'}>
            Quotes match the exact text, but still case-insensitive.
          </SyntaxRow>
        </SyntaxTable>
        <Typography variant="body1">
          <b>Note</b>: AND, OR and NOT must be uppercase. Lowercase and/or/not are ordinary words.
          Full Text Search (see below) works a little differently.
          <br />
          <br />
        </Typography>
        <Typography variant="h6">Filters</Typography>
        <Typography variant="body1">
          Use the <b>+ Filter</b> button to filter by title, tag, and date. Applied filters show as
          chips.
          <br />
          <br />
          You can also type/paste filters straight into the search box. Use quotes if the term has
          spaces.
          <br />
        </Typography>
        <SyntaxTable>
          <SyntaxRow query="title:a" showTyped>
            Video title contains the phrase
          </SyntaxRow>
          <SyntaxRow query="tag:a" showTyped>
            Include videos that have the tag
          </SyntaxRow>
          <SyntaxRow query="-tag:a" showTyped>
            Exclude videos that have the tag
          </SyntaxRow>
          <SyntaxRow dateFilter="YYYY-MM-DD..YYYY-MM-DD">Date is within the range</SyntaxRow>
          <SyntaxRow dateFilter=">=YYYY-MM-DD">On or after a date</SyntaxRow>
          <SyntaxRow dateFilter="<=YYYY-MM-DD">On or before a date</SyntaxRow>
        </SyntaxTable>
        <Typography variant="body1">
          <br />
        </Typography>
        <Typography variant="h6">Full Text Search</Typography>
        <Typography variant="body1">
          Toggle it from the <b>Settings</b> button. Searches the entire video transcript and
          returns snippets ranked by relevance, no timestamp
          <br />
          <br />
          The search syntax and filters work the same, with these differences:
          <br />
        </Typography>
        <SyntaxTable>
          <SyntaxRow query="a or b" fts>
            Lowercase or becomes OR, so typing <Code>a or b</Code> becomes <Code>a OR b</Code>
          </SyntaxRow>
          <SyntaxRow query="NOT a b" fts>
            AND and NOT by default apply to one word. To apply to a phrase, use quotes (e.g.{' '}
            <Code>NOT "a b"</Code>)
          </SyntaxRow>
          <SyntaxRow query={'"quoted text"'} fts>
            Quotes only keep the words together as a phrase, punctuation is still ignored
          </SyntaxRow>
          <SyntaxRow literal="*  ?">Not supported: ignored like punctuation</SyntaxRow>
        </SyntaxTable>
        <Typography variant="body1">
          <b>Tip</b>: Useful if you don't remember the exact wording of a sentence but remember some
          keywords. Since snippets may not show the sentence you're looking for, you can use Full
          Text Search first to find the video, then search for the sentence with default search to
          locate the timestamp.
        </Typography>
        <Typography variant="body1">
          <br />
        </Typography>
        <Typography variant="h6">Keyboard shortcuts</Typography>
        <Typography variant="body1">
          These shortcuts work while a YouTube player is open, except when the player or a text box is focused.
        </Typography>
        <SyntaxTable headers={['Key', 'Action']}>
          <SyntaxRow literal="K">Play/pause</SyntaxRow>
          <SyntaxRow literal="J  L">Seek back/forward (5 seconds by default)</SyntaxRow>
          <SyntaxRow literal=",  .">Seek back/forward one frame (pauses the video)</SyntaxRow>
          <SyntaxRow literal="<  >">
            Set playback speed slower/faster (0.25 intervals by default)
          </SyntaxRow>
          <SyntaxRow literal="[  ]">Jump to previous/next matched subtitle</SyntaxRow>
        </SyntaxTable>
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
