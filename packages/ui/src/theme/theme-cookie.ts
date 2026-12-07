export const THEME_COOKIE = 'rerun-theme'

export const THEME_COOKIE_MAX_AGE = 365 * 24 * 60 * 60

// next-themes' default localStorage key: the bootstrap seeds it before next-themes reads it.
export const THEME_STORAGE_KEY = 'theme'

export type ThemePreference = 'light' | 'dark' | 'system'
