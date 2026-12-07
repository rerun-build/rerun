export const THEME_COOKIE = 'rerun-theme'

export const THEME_COOKIE_MAX_AGE = 365 * 24 * 60 * 60

// Clé localStorage par défaut de next-themes : le bootstrap l'amorce avant que next-themes la lise.
export const THEME_STORAGE_KEY = 'theme'

export type ThemePreference = 'light' | 'dark' | 'system'
