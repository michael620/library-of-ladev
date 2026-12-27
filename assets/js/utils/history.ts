export interface HistoryItem {
  id: string;
  subtitleId: number;
  videoUrl: string;
  startTime: number;
  viewedAt: number;
}

export interface RecordHistoryInput {
  subtitleId: number;
  videoUrl: string;
  startTime: number;
}

export const HISTORY_KEY = 'history-items';
const PAUSED_KEY = 'settings-historyPaused';
export const MAX_HISTORY_ITEMS = 500;

const isHistoryItem = (value: unknown): value is HistoryItem => {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    Number.isInteger(v.subtitleId) &&
    typeof v.videoUrl === 'string' &&
    Number.isFinite(v.startTime) &&
    Number.isFinite(v.viewedAt)
  );
};

/** Most recently viewed first. */
export const getHistory = (): HistoryItem[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(isHistoryItem) : [];
  } catch {
    return [];
  }
};

const setHistory = (items: HistoryItem[]): void => {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
};

export const isHistoryPaused = (): boolean => localStorage.getItem(PAUSED_KEY) === 'true';

export const setHistoryPaused = (paused: boolean): void => {
  localStorage.setItem(PAUSED_KEY, String(paused));
};

export const recordHistory = ({ subtitleId, videoUrl, startTime }: RecordHistoryInput): void => {
  if (!Number.isInteger(subtitleId) || isHistoryPaused()) return;
  const id = String(subtitleId);
  const rest = getHistory().filter((it) => it.id !== id);
  const entry: HistoryItem = { id, subtitleId, videoUrl, startTime, viewedAt: Date.now() };
  try {
    setHistory([entry, ...rest].slice(0, MAX_HISTORY_ITEMS));
  } catch {
    // Storage full or unavailable: history is best-effort and must never break playback.
  }
};

export const removeFromHistory = (ids: Iterable<string>): void => {
  const drop = new Set(ids);
  const items = getHistory();
  const next = items.filter((it) => !drop.has(it.id));
  if (next.length !== items.length) setHistory(next);
};

export const clearHistory = (): void => {
  localStorage.removeItem(HISTORY_KEY);
};
