export function isShortcutBlocked(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return true;
  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  const el = event.target;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit'].includes(type);
  }
  return !!el.closest('[role="dialog"], [role="menu"], [role="listbox"]');
}

export const FRAME_SECONDS = 1 / 30;

export interface NumberSetting {
  key: string;
  defaultValue: number;
  min: number;
  max: number;
  decimals: number;
  arrowStep: number;
}

export const SEEK_SECONDS: NumberSetting = {
  key: 'settings-seekSeconds',
  defaultValue: 5,
  min: 1,
  max: 600,
  decimals: 0,
  arrowStep: 1,
};

export const SPEED_STEP: NumberSetting = {
  key: 'settings-speedStep',
  defaultValue: 0.25,
  min: 0.05,
  max: 1,
  decimals: 2,
  arrowStep: 0.1,
};

export function settingError(setting: NumberSetting, text: string): string | null {
  const { min, max, decimals } = setting;
  const range = `${min} to ${max}`;
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value) || value < min || value > max) return range;
  const scaled = value * 10 ** decimals;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-9) {
    return decimals === 0 ? 'Whole numbers only' : `Up to ${decimals} decimal places`;
  }
  return null;
}

export function getSetting(setting: NumberSetting): number {
  const stored = localStorage.getItem(setting.key);
  return stored !== null && !settingError(setting, stored) ? Number(stored) : setting.defaultValue;
}

export function setSetting(setting: NumberSetting, value: number): void {
  localStorage.setItem(setting.key, String(value));
}

export const MIN_RATE = 0.25;
export const MAX_RATE = 2;

export function stepRate(rate: number, step: number, faster: boolean): number {
  const next = Math.round((rate + (faster ? step : -step)) * 100) / 100;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, next));
}
