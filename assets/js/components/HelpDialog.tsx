import type { ReactNode } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';

export interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

interface SyntaxRowProps {
  code: string;
  children: ReactNode;
}

function SyntaxRow({ code, children }: SyntaxRowProps) {
  return (
    <>
      <Typography display="inline" variant="body1" fontFamily={['monospace', 'monospace']}>
        <b>{code}</b>
      </Typography>
      <Typography display="inline" variant="body1">
        : {children}
        <br />
      </Typography>
    </>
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
          <b>Note</b>: Since timestamps are split by sentences, you may not find a phrase if it
          spans across multiple sentences.
          <br />
          <br />
        </Typography>
        <Typography variant="h6">Search syntax</Typography>
        <SyntaxRow code="a AND b">Both appear in the same sentence</SyntaxRow>
        <SyntaxRow code="a OR b">Either appears</SyntaxRow>
        <SyntaxRow code="NOT a  /  -a">
          Exclude a
        </SyntaxRow>
        <SyntaxRow code="(a OR b) NOT c">
          Brackets group terms. Brackets must be balanced. Without brackets NOT is applied first, then AND, then OR.
        </SyntaxRow>
        <SyntaxRow code="?">
          Wildcard that matches one character. Note: If at the end of a word it's treated as ordinary punctuation.
        </SyntaxRow>
        <SyntaxRow code="*">Wildcard that matches zero or more characters.</SyntaxRow>
        <SyntaxRow code={'"a, b?"'}>
          Quotes match the exact text, but still case-insensitive.
        </SyntaxRow>
        <Typography variant="body1">
          <b>Note</b>: AND, OR and NOT must be uppercase. Lowercase and/or/not are ordinary words. Full Text Search works a little differently, see its section
          below.
          <br />
          <br />
        </Typography>
        <Typography variant="h6">Filters</Typography>
        <Typography variant="body1">
          Use the <b>+ Filter</b> button to filter by title, tag, and date. Applied filters show as chips. Click a chip to edit it, or click ✕ to remove it.
          <br />
          <br />
          You can also type/paste filters straight into the search box. Use quotes if the term has spaces.
          <br />
        </Typography>
        <SyntaxRow code="title:a">Video title contains the word</SyntaxRow>
        <SyntaxRow code="tag:a">Include videos that have the tag</SyntaxRow>
        <SyntaxRow code="-tag:a">Exclude videos that have the tag</SyntaxRow>
        <SyntaxRow code="date:YYYY-MM-DD..YYYY-MM-DD">Date is within the range</SyntaxRow>
        <SyntaxRow code="date:>=YYYY-MM-DD">On or after a date</SyntaxRow>
        <SyntaxRow code="date:<=YYYY-MM-DD">On or before a date</SyntaxRow>
        <Typography variant="body1">
          <br />
        </Typography>
        <Typography variant="h6">Full Text Search</Typography>
        <Typography variant="body1">
          Toggle it from the <b>Settings</b> button. Search from the entire video transcript, no timestamp
          <br />
          <br />
          The search syntax and filters work the same, with these differences:
          <br />
        </Typography>
        <SyntaxRow code="a b">
          All words must appear, in any order.
        </SyntaxRow>
        <SyntaxRow code="a or b">Lowercase or also means OR</SyntaxRow>
        <SyntaxRow code={'NOT a b  /  -a b'}>
          Only a is excluded (a), to exclude a phrase, use quotes
        </SyntaxRow>
        <SyntaxRow code={'"quoted text"'}>
          Quotes only keep the words together as a phrase, punctuation is still ignored
        </SyntaxRow>
        <SyntaxRow code={'*  ?'}>Not supported: ignored like punctuation</SyntaxRow>
        <Typography variant="body1">
          <b>Note</b>: Snippets are ranked by relevance. It doesn&apos;t work well if the search
          terms match across a large context window.
          <br />
          <b>Tip</b>: You can use Full Text Search first, then search again once you find the exact
          sentence with Full Text Search off to locate the timestamp.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
