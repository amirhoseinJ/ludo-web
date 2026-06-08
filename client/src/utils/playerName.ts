const LAST_PLAYER_NAME_KEY = 'ludo-last-player-name';

export function readRememberedPlayerName(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = window.localStorage.getItem(LAST_PLAYER_NAME_KEY);
    return stored?.trim() ?? '';
  } catch {
    return '';
  }
}

export function rememberPlayerName(name: string) {
  if (typeof window === 'undefined') return;
  const trimmed = name.trim();
  if (!trimmed) return;
  try {
    window.localStorage.setItem(LAST_PLAYER_NAME_KEY, trimmed);
  } catch {
    // Ignore storage errors.
  }
}
