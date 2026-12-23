import { useEffect, useRef, useState } from 'react';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Popper from '@mui/material/Popper';
import Typography from '@mui/material/Typography';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Divider from '@mui/material/Divider';
import Link from '@mui/material/Link';
import { Link as InertiaLink } from '@inertiajs/react';
import QueryChips from '@/components/QueryChips';
import type { SearchParams, TagsMap } from '@/types';

export interface ResultsInfoProps {
  appliedQuery?: { params: SearchParams | undefined; tags: TagsMap };
  hasPendingChanges?: boolean;
  bookmarkCollectionName?: string;
  onOpenChange?: (open: boolean) => void;
}

const CLOSE_DELAY_MS = 200;

export default function ResultsInfo(props: ResultsInfoProps) {
  const { appliedQuery, hasPendingChanges, bookmarkCollectionName, onOpenChange } = props;
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  useEffect(() => () => clearTimeout(closeTimer.current ?? undefined), []);

  const show = () => {
    clearTimeout(closeTimer.current ?? undefined);
    setOpen(true);
  };
  const hideSoon = () => {
    if (pinned) return;
    clearTimeout(closeTimer.current ?? undefined);
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  const close = () => {
    clearTimeout(closeTimer.current ?? undefined);
    setPinned(false);
    setOpen(false);
  };

  // Close a pinned popover on a click outside it.
  useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [pinned]);

  if (!appliedQuery && !bookmarkCollectionName) return null;

  return (
    <Box
      ref={anchorRef}
      component="span"
      sx={{ display: 'inline-flex', verticalAlign: 'middle', ml: 0.5 }}
      onMouseEnter={show}
      onMouseLeave={hideSoon}
      onFocus={show}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <IconButton
        size="small"
        aria-label={
          hasPendingChanges
            ? 'Results info: the search has changes not applied yet'
            : 'Results info'
        }
        aria-expanded={open}
        onClick={() => {
          if (pinned) {
            close();
          } else {
            setPinned(true);
            show();
          }
        }}
        sx={{ p: 0.25 }}
      >
        <Badge color="primary" variant="dot" invisible={!hasPendingChanges} overlap="circular">
          <InfoOutlinedIcon fontSize="small" />
        </Badge>
      </IconButton>
      <Popper open={open} anchorEl={anchorRef.current} placement="bottom-start" disablePortal>
        <Paper elevation={6} sx={{ p: 2, mt: 0.5, maxWidth: 420 }}>
          {appliedQuery ? (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Showing results for:
              </Typography>
              <QueryChips params={appliedQuery.params} tags={appliedQuery.tags} />
            </Box>
          ) : null}
          {appliedQuery && hasPendingChanges ? (
            <Typography
              variant="body2"
              sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 1 }}
            >
              {/* Same as the icon's badge dot, so the two read as one signal. */}
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: 'primary.main',
                  flexShrink: 0,
                }}
              />
              Search bar contains unapplied changes.
            </Typography>
          ) : null}
          {bookmarkCollectionName ? (
            <>
              {appliedQuery ? <Divider sx={{ my: 1.5 }} /> : null}
              <Typography variant="body2" color="text.secondary">
                <Link component={InertiaLink} href="/bookmarks">
                  Bookmarks
                </Link>{' '}
                save to: <strong>{bookmarkCollectionName}</strong>
              </Typography>
            </>
          ) : null}
        </Paper>
      </Popper>
    </Box>
  );
}
