// Kept out of a 'use client' module: DisplayPreferencesBootstrap, a server component, writes them into
// its inline script, and a client module would hand it `undefined` instead.
export const APP_FONT_ATTRIBUTE = 'data-app-font'

export const APP_FONT_STORAGE_KEY = 'rerun.app-font'

export const APP_FONTS = ['default', 'system', 'serif'] as const
