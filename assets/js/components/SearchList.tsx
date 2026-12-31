import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import type { ListImperativeAPI } from 'react-window';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import ListSubheader from '@mui/material/ListSubheader';
import ResultsInfo from '@/components/ResultsInfo';
import List from '@mui/material/List';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import Snackbar from '@mui/material/Snackbar';
import SubtitleList from './SubtitleList';
import VideoListItem from './VideoListItem';
import VideoExportPopper from './VideoExportPopper';
import MobileOptionsPopper from './MobileOptionsPopper';
import BookmarkPickerMenu from './BookmarkPickerMenu';
import { groupSources } from '@/utils/groupSources';
import type {
  SearchParams,
  SearchResult,
  SubtitleWithVideo,
  TagsMap,
  Video,
  YouTubePlayer,
  LiveCurrentVideo,
} from '@/types';
import type { Collection } from '@/utils/bookmarks';
import { recordHistory } from '@/utils/history';
import {
  FRAME_SECONDS,
  SEEK_SECONDS,
  SPEED_STEP,
  getSetting,
  isShortcutBlocked,
  stepRate,
} from '@/utils/playerShortcuts';

const PLAYER_PLAYING = 1;
const PLAYER_PAUSED = 2;
const SEEK_GRACE_MS = 250;
const SEEK_MAX_MS = 10_000;

/**
 * Snackbar payload returned from the page-level bookmark handlers.
 * A handler may return null/undefined to indicate "no message" (e.g. when the
 * operation was a no-op because the active collection wasn't set).
 */
export type BookmarkHandlerResult = { message: string } | null | undefined;

interface CurrentVideoRef {
  url: string;
  i: number;
}

export interface SearchListProps {
  isLoading: boolean;
  isLoadingSubtitle: boolean;
  showTags: boolean;
  syncSubtitles: boolean;
  setSyncSubtitles?: (next: boolean) => void;
  showMatchPreviews: boolean;
  searchResult?: SearchResult;
  text?: string;
  appliedQuery?: SearchParams;
  hasPendingChanges?: boolean;
  /** True in the /bookmarks page; suppresses pagination and tweaks copy. */
  bookmarksMode?: boolean;
  historyMode?: boolean;
  noMoreResultsToFetch?: boolean;
  onFetchMoreResults: (node: HTMLElement | null) => void;
  onFetchMoreSubtitles: (node: HTMLElement | null, i: number, url: string) => void;
  fetchSubtitles: (i: number, url: string, fetchAll?: boolean) => unknown;
  tags: TagsMap;
  collections: Collection[];
  lastUsedCollectionName?: string;
  bookmarkedIdsByVideoUrl?: Map<string, Set<string>>;
  bookmarkedCollectionIdsByItemId?: Map<string, Set<string>>;
  onBookmarkToggle?: (subtitle: SubtitleWithVideo) => BookmarkHandlerResult;
  onOpenBookmarkPicker?: (subtitle: SubtitleWithVideo) => void;
  onPickCollection?: (collection: Collection, subtitle: SubtitleWithVideo) => BookmarkHandlerResult;
  onCreateCollection?: (name: string, subtitle: SubtitleWithVideo) => BookmarkHandlerResult;
  isAdmin?: boolean;
  onClickEdit?: (video: Video) => void;
  onClickTag?: (tag: string, exclude: boolean) => void;
  onClickDate?: (date: string, onOrBefore: boolean) => void;
}

export default function SearchList(props: SearchListProps) {
  const {
    isLoading,
    isLoadingSubtitle,
    showTags,
    syncSubtitles,
    setSyncSubtitles,
    showMatchPreviews,
    onBookmarkToggle,
    onOpenBookmarkPicker,
    onPickCollection,
    onCreateCollection,
    collections,
    lastUsedCollectionName,
    bookmarkedIdsByVideoUrl,
    bookmarkedCollectionIdsByItemId,
  } = props;

  const player = useRef<YouTubePlayer | null>(null);
  const subtitleContainerRef = useRef<ListImperativeAPI | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [currentTime, setCurrentTime] = useState<number | null>(null);
  const [revealToken, setRevealToken] = useState(0);
  const lastSeekRef = useRef<{ time: number; at: number } | null>(null);
  const seekPlayer = useCallback((p: YouTubePlayer, time: number) => {
    p.seekTo(time, true);
    lastSeekRef.current = { time, at: Date.now() };
  }, []);
  const playerTime = useCallback((p: YouTubePlayer) => {
    const last = lastSeekRef.current;
    if (last) {
      const age = Date.now() - last.at;
      const state = p.getPlayerState();
      // SEEK_GRACE_MS used to account for delay from YouTube player state
      const settled = (state === PLAYER_PLAYING || state === PLAYER_PAUSED) && age > SEEK_GRACE_MS;
      if (!settled && age < SEEK_MAX_MS) return last.time;
      lastSeekRef.current = null;
    }
    return p.getCurrentTime();
  }, []);
  const [videoOptionsAnchorEl, setVideoOptionsAnchorEl] = useState<HTMLElement | null>(null);
  const [mobileOptionsAnchorEl, setMobileOptionsAnchorEl] = useState<HTMLElement | null>(null);
  const [hostEl, setHostEl] = useState<HTMLElement | null>(null);
  const [currentVideo, setCurrentVideo] = useState<CurrentVideoRef | null>(null);
  const [popperSubtitle, setPopperSubtitle] = useState<SubtitleWithVideo | null>(null);
  const [bookmarkPickerAnchorEl, setBookmarkPickerAnchorEl] = useState<HTMLElement | null>(null);
  const [bookmarkPickerSubtitle, setBookmarkPickerSubtitle] = useState<SubtitleWithVideo | null>(
    null
  );
  const [selectedSourceByGroup, setSelectedSourceByGroup] = useState<Map<number, number>>(
    new Map()
  );
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [theatreMode, setTheatreMode] = useState<boolean>(() => {
    return localStorage.getItem('settings-theatreMode') === 'true';
  });

  const [showTimeline, setShowTimeline] = useState<boolean>(
    () => localStorage.getItem('settings-showTimeline') === 'true'
  );
  const toggleShowTimeline = useCallback(() => {
    setShowTimeline((prev) => {
      localStorage.setItem('settings-showTimeline', String(!prev));
      return !prev;
    });
  }, []);

  const toggleTheatreMode = useCallback(() => {
    setTheatreMode((prev) => {
      const next = !prev;
      localStorage.setItem('settings-theatreMode', String(next));
      return next;
    });
  }, []);

  const handleSelectSource = useCallback(
    (groupId: number, videoId: number, groupSourceList: Video[]) => {
      setSelectedSourceByGroup((prev) => {
        const next = new Map(prev);
        next.set(groupId, videoId);
        return next;
      });
      // If the currently-open row belongs to this group, keep it open but
      // re-point it at the newly-selected source so the player swaps inline.
      const newSource = groupSourceList.find((s) => s.videoId === videoId);
      setOpen((prevOpen) => {
        if (prevOpen !== null && newSource && groupSourceList.some((s) => s.url === prevOpen)) {
          const idx = props.searchResult?.findIndex((v) => v.url === newSource.url) ?? -1;
          setCurrentVideo(idx >= 0 ? { url: newSource.url, i: idx } : null);
          return newSource.url;
        }
        return prevOpen;
      });
    },
    [props.searchResult]
  );

  const handleClickSubtitleListItem = useCallback(
    (key: string, video: Video, i: number) => {
      if (open === key) {
        setOpen(null);
        setCurrentVideo(null);
      } else {
        setOpen(key);
        setCurrentVideo({ url: video.url, i });
      }
    },
    [open]
  );

  const handleClickMobileSubtitleOption = useCallback(
    (event: React.MouseEvent<HTMLElement>, subtitleData: SubtitleWithVideo) => {
      if (mobileOptionsAnchorEl === event.currentTarget) {
        return;
      }
      setMobileOptionsAnchorEl(event.currentTarget);
      setPopperSubtitle(subtitleData);
    },
    [mobileOptionsAnchorEl]
  );

  const onCollapseVideoListItem = useCallback(() => {
    setVideoOptionsAnchorEl(null);
    setMobileOptionsAnchorEl(null);
  }, []);

  const { historyMode } = props;
  const handleClickSubtitle = useCallback(
    (subtitle: SubtitleWithVideo) => {
      if (player.current) seekPlayer(player.current, subtitle.startTime);
      setCurrentTime(subtitle.startTime);
      if (!historyMode) recordHistory(subtitle);
    },
    [historyMode, seekPlayer]
  );

  const showSnackbar = useCallback((message: string) => {
    setSnackbarMessage(message);
    setSnackbarOpen(true);
  }, []);

  const handleClickCopy = useCallback(
    (event: React.MouseEvent<HTMLElement>, text: string) => {
      event.stopPropagation();
      navigator.clipboard.writeText(text);
      showSnackbar('Copied!');
    },
    [showSnackbar]
  );

  const toggleVideoOptions = useCallback((event: React.MouseEvent<HTMLElement>) => {
    setVideoOptionsAnchorEl((prev) => (prev ? null : event.currentTarget));
  }, []);

  const handleBookmarkToggle = useCallback(
    (subtitleData: SubtitleWithVideo) => {
      if (!onBookmarkToggle) return;
      const result = onBookmarkToggle(subtitleData);
      if (result && result.message) showSnackbar(result.message);
    },
    [onBookmarkToggle, showSnackbar]
  );

  const handleOpenBookmarkPicker = useCallback(
    (anchorEl: HTMLElement, subtitleData: SubtitleWithVideo) => {
      setBookmarkPickerAnchorEl(anchorEl);
      setBookmarkPickerSubtitle(subtitleData);
      if (onOpenBookmarkPicker) onOpenBookmarkPicker(subtitleData);
    },
    [onOpenBookmarkPicker]
  );

  const handleCloseBookmarkPicker = useCallback(() => {
    setBookmarkPickerAnchorEl(null);
    setBookmarkPickerSubtitle(null);
  }, []);

  const handlePickCollection = useCallback(
    (collection: Collection, subtitleData: SubtitleWithVideo | null) => {
      if (!onPickCollection || !subtitleData) return;
      const result = onPickCollection(collection, subtitleData);
      if (result && result.message) showSnackbar(result.message);
    },
    [onPickCollection, showSnackbar]
  );

  const handleCreateCollection = useCallback(
    (name: string, subtitleData: SubtitleWithVideo | null) => {
      if (!onCreateCollection || !subtitleData) return;
      try {
        const result = onCreateCollection(name, subtitleData);
        if (result && result.message) showSnackbar(result.message);
      } catch (err) {
        showSnackbar(err instanceof Error ? err.message : String(err));
      }
    },
    [onCreateCollection, showSnackbar]
  );

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (syncSubtitles && player.current) {
      interval = setInterval(() => {
        if (player.current) setCurrentTime(Math.floor(playerTime(player.current)));
      }, 1000);
    } else {
      setCurrentTime(null);
    }
    return () => {
      if (interval !== undefined) clearInterval(interval);
    };
  }, [syncSubtitles, player.current]);

  const _onReady = useCallback((event: { target: YouTubePlayer }) => {
    player.current = event.target;
  }, []);

  let searchResultText: string;
  const streamCount = new Set(props.searchResult?.map((v) => v.groupId ?? v.url)).size;
  if (props.bookmarksMode) {
    const count = props.searchResult?.length || 0;
    const videos = `video${count === 1 ? '' : 's'}`;
    searchResultText = historyMode
      ? `Displaying ${count} recently viewed ${videos}.`
      : `Displaying ${count} bookmarked ${videos}.`;
  } else {
    if (!props.searchResult?.length) {
      searchResultText = 'No results.';
    } else {
      const videos = `${streamCount} video${streamCount === 1 ? '' : 's'}`;
      searchResultText = props.noMoreResultsToFetch
        ? `Displaying all ${videos}.`
        : `Displaying the first ${videos}...`;
    }
  }

  const liveCurrentVideo = useMemo<LiveCurrentVideo | null>(() => {
    if (!currentVideo) return null;
    const idx = props.searchResult?.findIndex((v) => v.url === currentVideo.url);
    if (idx === undefined || idx < 0 || !props.searchResult) return null;
    return { video: props.searchResult[idx], i: idx };
  }, [currentVideo, props.searchResult]);

  useEffect(() => {
    if (currentVideo && !liveCurrentVideo) {
      setOpen(null);
      setCurrentVideo(null);
    }
  }, [currentVideo, liveCurrentVideo]);

  useEffect(() => {
    if (!open) player.current = null;
    lastSeekRef.current = null;
    setCurrentTime(null);
  }, [open]);

  const { fetchSubtitles, text: searchText, bookmarksMode } = props;
  useEffect(() => {
    if (!liveCurrentVideo || bookmarksMode || !searchText) return;
    const { video, i } = liveCurrentVideo;
    if (
      video.subtitles &&
      !video.matches &&
      !video.noMoreSubtitlesToFetch &&
      video.subtitles.length < Number(video.total)
    ) {
      fetchSubtitles(i, video.url);
    }
  }, [liveCurrentVideo?.video.url]);

  const seekAndReveal = useCallback(
    (subtitle: SubtitleWithVideo) => {
      handleClickSubtitle(subtitle);
      setRevealToken((n) => n + 1);
    },
    [handleClickSubtitle]
  );

  useEffect(() => {
    if (!liveCurrentVideo) return;
    const video = liveCurrentVideo.video;
    const lines = video.matchedSubtitles ?? video.subtitles ?? [];

    const seekBy = (p: YouTubePlayer, seconds: number) =>
      seekPlayer(p, Math.max(0, playerTime(p) + seconds));

    const jumpToMatch = (p: YouTubePlayer, forward: boolean) => {
      const t = playerTime(p);
      const target = forward
        ? lines.find((s) => s.startTime > t + 0.5)
        : [...lines].reverse().find((s) => s.startTime < t - 3);
      if (!target) {
        showSnackbar(forward ? 'No later match' : 'No earlier match');
        return;
      }
      seekAndReveal({
        subtitleId: target.subtitleId,
        videoUrl: video.url,
        startTime: target.startTime,
        text: target.text,
        timestamp: target.timestamp,
      });
    };

    const stepFrame = (p: YouTubePlayer, forward: boolean) => {
      p.pauseVideo();
      seekBy(p, forward ? FRAME_SECONDS : -FRAME_SECONDS);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const p = player.current;
      if (!p || isShortcutBlocked(event)) return;
      switch (event.key.toLowerCase()) {
        case 'k':
          if (p.getPlayerState() === 1) p.pauseVideo();
          else p.playVideo();
          break;
        case 'j':
          seekBy(p, -getSetting(SEEK_SECONDS));
          break;
        case 'l':
          seekBy(p, getSetting(SEEK_SECONDS));
          break;
        case ',':
          stepFrame(p, false);
          break;
        case '.':
          stepFrame(p, true);
          break;
        case '<':
        case '>': {
          const rate = stepRate(p.getPlaybackRate(), getSetting(SPEED_STEP), event.key === '>');
          p.setPlaybackRate(rate);
          showSnackbar(`Speed ${rate}×`);
          break;
        }
        case '[':
          jumpToMatch(p, false);
          break;
        case ']':
          jumpToMatch(p, true);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [liveCurrentVideo, seekAndReveal, showSnackbar, seekPlayer, playerTime]);

  const currentVideoBookmarkedIds = useMemo(() => {
    if (!liveCurrentVideo || !bookmarkedIdsByVideoUrl) return new Set<string>();
    return bookmarkedIdsByVideoUrl.get(liveCurrentVideo.video.url) || new Set<string>();
  }, [liveCurrentVideo, bookmarkedIdsByVideoUrl]);

  // Grouped sources for search mode (one entry per stream group).
  const groupedSources = useMemo(() => {
    if (props.bookmarksMode || !props.searchResult?.length) return [];
    return groupSources(props.searchResult, selectedSourceByGroup);
  }, [props.bookmarksMode, props.searchResult, selectedSourceByGroup]);

  const openGroup = useMemo(() => {
    if (!liveCurrentVideo) return null;
    return groupedSources.find((g) => g.sources.some((s) => s.url === liveCurrentVideo.video.url));
  }, [groupedSources, liveCurrentVideo]);

  return props.searchResult ? (
    <>
      <ListSubheader component="div" sx={{ zIndex: infoOpen ? 2 : 0, lineHeight: 1.5 }}>
        {searchResultText}
        <ResultsInfo
          appliedQuery={
            props.bookmarksMode ? undefined : { params: props.appliedQuery, tags: props.tags }
          }
          hasPendingChanges={props.hasPendingChanges}
          bookmarkCollectionName={
            lastUsedCollectionName && onBookmarkToggle ? lastUsedCollectionName : undefined
          }
          onOpenChange={setInfoOpen}
        />
      </ListSubheader>
      <List sx={{ width: '100%', bgcolor: 'background.paper' }}>
        {props.bookmarksMode || !props.searchResult.length
          ? // Bookmarks mode (or empty): rows have no group fields — render flat, one row per Video.
            props.searchResult.map((video, i) => {
              return (
                <VideoListItem
                  key={video.url}
                  {...{
                    video,
                    open,
                    onCollapseVideoListItem,
                    handleClickSubtitleListItem,
                    i,
                    showTags,
                    showMatchPreviews,
                    toggleVideoOptions,
                    _onReady,
                    text: props.text,
                    tags: props.tags,
                    onFetchMoreSubtitles: props.onFetchMoreSubtitles,
                    setHostEl,
                    isMobile,
                    theatreMode: open === video.url ? theatreMode : undefined,
                    isAdmin: props.isAdmin,
                    onClickEdit: props.onClickEdit,
                    onClickTag: props.onClickTag,
                    onClickDate: props.onClickDate,
                    showTimeline: showTimeline && (!!props.text || !!props.bookmarksMode),
                    onSeekSubtitle: seekAndReveal,
                  }}
                />
              );
            })
          : // Search mode: group sources, render one row per group.
            groupedSources.map((group) => {
              const video = group.visible as Video;
              const i = props.searchResult!.findIndex((v) => v.url === video.url);
              return (
                <VideoListItem
                  key={group.groupId}
                  {...{
                    video,
                    open,
                    onCollapseVideoListItem,
                    handleClickSubtitleListItem,
                    i,
                    showTags,
                    showMatchPreviews,
                    toggleVideoOptions,
                    _onReady,
                    text: props.text,
                    tags: props.tags,
                    onFetchMoreSubtitles: props.onFetchMoreSubtitles,
                    setHostEl,
                    isMobile,
                    theatreMode: open === video.url ? theatreMode : undefined,
                    isAdmin: props.isAdmin,
                    onClickEdit: props.onClickEdit,
                    onClickTag: props.onClickTag,
                    onClickDate: props.onClickDate,
                    showTimeline: showTimeline && (!!props.text || !!props.bookmarksMode),
                    onSeekSubtitle: seekAndReveal,
                    sources: group.sources as Video[],
                  }}
                />
              );
            })}
      </List>
      {!props.searchResult?.length ? (
        ''
      ) : props.noMoreResultsToFetch ? (
        <ListSubheader component="div" sx={{ zIndex: 0 }}>
          No more results to show.
        </ListSubheader>
      ) : (
        <LinearProgress
          ref={props.onFetchMoreResults}
          sx={{ visibility: isLoading ? 'visible' : 'hidden' }}
        />
      )}
      <Snackbar
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        open={snackbarOpen}
        onClose={() => setSnackbarOpen(false)}
        autoHideDuration={3000}
        message={snackbarMessage}
      />
      <VideoExportPopper
        anchorEl={videoOptionsAnchorEl}
        onClose={() => setVideoOptionsAnchorEl(null)}
        liveCurrentVideo={liveCurrentVideo}
        player={player}
        bookmarksMode={props.bookmarksMode}
        isLoadingSubtitle={isLoadingSubtitle}
        fetchSubtitles={props.fetchSubtitles}
        onError={showSnackbar}
        isMobile={isMobile}
        theatreMode={theatreMode}
        toggleTheatreMode={toggleTheatreMode}
        showTimeline={showTimeline}
        toggleShowTimeline={toggleShowTimeline}
        syncSubtitles={syncSubtitles}
        setSyncSubtitles={setSyncSubtitles}
        sources={openGroup?.sources}
        sourceValue={openGroup ? (openGroup.visible.videoId as number) : undefined}
        onSelectSource={
          openGroup
            ? (videoId: number) =>
                handleSelectSource(openGroup.groupId, videoId, openGroup.sources as Video[])
            : undefined
        }
      />
      <MobileOptionsPopper
        anchorEl={mobileOptionsAnchorEl}
        onClose={() => setMobileOptionsAnchorEl(null)}
        isPickerOpen={!!bookmarkPickerAnchorEl}
        subtitle={popperSubtitle}
        bookmarkedIdsByVideoUrl={bookmarkedIdsByVideoUrl}
        onCopy={handleClickCopy}
        onBookmarkToggle={onBookmarkToggle ? handleBookmarkToggle : undefined}
        onOpenBookmarkPicker={
          onOpenBookmarkPicker || onPickCollection ? handleOpenBookmarkPicker : undefined
        }
        showBookmarkControls={!!(onBookmarkToggle || onOpenBookmarkPicker || onPickCollection)}
      />
      <BookmarkPickerMenu
        anchorEl={bookmarkPickerAnchorEl}
        subtitle={bookmarkPickerSubtitle}
        collections={collections}
        bookmarkedCollectionIdsByItemId={bookmarkedCollectionIdsByItemId}
        onClose={handleCloseBookmarkPicker}
        onPickCollection={handlePickCollection}
        onCreateCollection={handleCreateCollection}
      />
      <SubtitleList
        {...{
          subtitleContainerRef,
          video: liveCurrentVideo?.video,
          handleClickSubtitle,
          handleClickCopy,
          currentTime,
          autoScroll: syncSubtitles,
          revealToken,
          onFetchMoreSubtitles: props.onFetchMoreSubtitles,
          i: liveCurrentVideo?.i,
          isLoadingSubtitle,
          rowHeight: isMobile || theatreMode ? 120 : 96,
          hostEl,
          handleClickMobileSubtitleOption,
          bookmarkedIds: currentVideoBookmarkedIds,
          onBookmarkToggle: onBookmarkToggle ? handleBookmarkToggle : undefined,
          onOpenBookmarkPicker:
            onOpenBookmarkPicker || onPickCollection ? handleOpenBookmarkPicker : undefined,
          lastUsedCollectionName,
          theatreMode: theatreMode && !isMobile,
        }}
      />
    </>
  ) : (
    ''
  );
}
