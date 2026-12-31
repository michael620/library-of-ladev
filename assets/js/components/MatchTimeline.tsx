import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import type { Subtitle, SubtitleWithVideo, YouTubePlayer } from '@/types';

export interface MatchTimelineProps {
  subtitles: Subtitle[];
  videoUrl: string;
  player: YouTubePlayer;
  onSeek: (subtitle: SubtitleWithVideo) => void;
}

// Group markers that are close to each other
const BUCKET_PERCENT = 0.5;
const POLL_MS = 500;

export default function MatchTimeline({ subtitles, videoUrl, player, onSeek }: MatchTimelineProps) {
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    const poll = () => {
      try {
        setDuration(player.getDuration() || 0);
        setCurrentTime(player.getCurrentTime() || 0);
      } catch {
        // Ignore
      }
    };
    poll();
    const interval = setInterval(poll, POLL_MS);
    return () => clearInterval(interval);
  }, [player]);

  const buckets = useMemo(() => {
    if (!duration) return [];
    const byKey = new Map<number, Subtitle[]>();
    for (const s of subtitles) {
      const percent = Math.min(100, (s.startTime / duration) * 100);
      const key = Math.round(percent / BUCKET_PERCENT) * BUCKET_PERCENT;
      const bucket = byKey.get(key);
      if (bucket) bucket.push(s);
      else byKey.set(key, [s]);
    }
    return [...byKey].map(([percent, items]) => ({
      percent,
      items,
    }));
  }, [subtitles, duration]);

  if (!duration || !subtitles.length) return null;

  const hourPercent = (3600 / duration) * 100;
  const seek = (s: Subtitle) =>
    onSeek({
      subtitleId: s.subtitleId,
      videoUrl,
      startTime: s.startTime,
      text: s.text,
      timestamp: s.timestamp,
    });

  return (
    <Box
      role="group"
      aria-label="Matches along the video"
      sx={{
        position: 'relative',
        height: 20,
        my: 0.5,
        borderRadius: 1,
        bgcolor: 'action.hover',
        ...(hourPercent < 100
          ? {
              backgroundImage: (theme) =>
                `linear-gradient(to right, ${theme.palette.divider} 1px, transparent 1px)`,
              backgroundSize: `${hourPercent}% 100%`,
              backgroundRepeat: 'repeat-x',
            }
          : {}),
      }}
    >
      {buckets.map(({ percent, items }) => (
        <Tooltip
          key={percent}
          title={
            <>
              {items.slice(0, 3).map((s) => (
                <div key={s.subtitleId}>
                  <b>{s.timestamp}</b> {s.text}
                </div>
              ))}
              {items.length > 3 ? <div>+{items.length - 3} more</div> : null}
            </>
          }
          disableInteractive
        >
          <Box
            component="button"
            type="button"
            tabIndex={-1}
            aria-label={`${items[0].timestamp} ${items[0].text}`}
            onClick={() => seek(items[0])}
            sx={{
              position: 'absolute',
              top: 0,
              left: `${percent}%`,
              width: 8,
              height: '100%',
              p: 0,
              border: 0,
              transform: 'translateX(-50%)',
              background: 'transparent',
              cursor: 'pointer',
              '&::after': {
                content: '""',
                position: 'absolute',
                left: 3,
                width: 2,
                top: items.length > 1 ? 2 : 5,
                bottom: items.length > 1 ? 2 : 5,
                borderRadius: 1,
                bgcolor: 'primary.main',
              },
              '&:hover::after': { left: 2, width: 4, top: 0, bottom: 0 },
            }}
          />
        </Tooltip>
      ))}
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${Math.min(100, (currentTime / duration) * 100)}%`,
          width: 2,
          transform: 'translateX(-50%)',
          bgcolor: 'text.primary',
          opacity: 0.6,
          pointerEvents: 'none',
        }}
      />
    </Box>
  );
}
