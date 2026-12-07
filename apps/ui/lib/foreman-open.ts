import type { SheetDetent } from '@/components/layout/useSheetResize'

export const FOREMAN_OPEN_STORAGE_KEY = 'rerun:foreman-open'
export const FOREMAN_OPEN_COOKIE = 'rerun-foreman-open'
export const FOREMAN_OPEN_COOKIE_MAX_AGE = 365 * 24 * 60 * 60

/**
 * The column's breakpoint, `md:`. Below it, it is no longer a grid track but a sheet over the
 * board: nothing is ever reopened there on load, and a gesture made there must not decide what the
 * desktop will find.
 */
export const FOREMAN_COLUMN_QUERY = '(max-width: 767.98px)'

export function parseForemanOpen(value: string | null | undefined): boolean | null {
    if (value === 'open') return true
    if (value === 'closed') return false
    return null
}

export function coversTheBoard(): boolean {
    try {
        return window.matchMedia(FOREMAN_COLUMN_QUERY).matches
    } catch {
        return false
    }
}

/** What the column defaults to on load. Nothing remembered on desktop: it opens. */
export function loadForemanOpen(): boolean {
    if (coversTheBoard()) return false
    try {
        return parseForemanOpen(localStorage.getItem(FOREMAN_OPEN_STORAGE_KEY)) ?? true
    } catch {
        return true
    }
}

/**
 * localStorage is the preference, the cookie only its mirror: it is what lets the server render the
 * right column, so it opens without sliding. Same setup as the theme, but without
 * `domain=.rerun.build`: the landing has no use for it.
 */
export function rememberForemanOpen(open: boolean): void {
    if (coversTheBoard()) return
    const value = open ? 'open' : 'closed'
    try {
        localStorage.setItem(FOREMAN_OPEN_STORAGE_KEY, value)
    } catch {}
    const parts = [`${FOREMAN_OPEN_COOKIE}=${value}`, 'path=/', `max-age=${FOREMAN_OPEN_COOKIE_MAX_AGE}`, 'SameSite=Lax']
    if (window.location.protocol === 'https:') parts.push('Secure')
    document.cookie = parts.join('; ')
}

export const FOREMAN_SHEET_DETENT_STORAGE_KEY = 'rerun:foreman-sheet-detent'

/** With no detent remembered, the mobile sheet is as tall as its content. */
export type ForemanSheetDetent = SheetDetent

export function loadForemanSheetDetent(): ForemanSheetDetent | null {
    try {
        const value = localStorage.getItem(FOREMAN_SHEET_DETENT_STORAGE_KEY)
        return value === 'medium' || value === 'large' ? value : null
    } catch {
        return null
    }
}

/** No cookie: on mobile the sheet is always closed on load, the server has nothing to render. */
export function rememberForemanSheetDetent(detent: ForemanSheetDetent): void {
    try {
        localStorage.setItem(FOREMAN_SHEET_DETENT_STORAGE_KEY, detent)
    } catch {}
}
