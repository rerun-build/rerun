import type { NotchIslandNotch } from '@rerun/contracts'
import { clamp01 } from './coworker-dock-placement'
import type { StoredNotchIsland } from './settings'

// Where the notch island stands, without Electron: a transparent window hung from the top edge,
// centred on the notch, large enough for the island at its widest and its shadow. On a screen without
// a notch it spans the whole top edge, so the page can slide the bar along it. Outside the island
// itself, clicks go through to the menu bar and the apps under it.

const ISLAND_WINDOW_WIDTH = 560
const ISLAND_WINDOW_HEIGHT = 320

type Area = { x: number; y: number; width: number; height: number }
type DisplayLike = { id: number; bounds: Area }

export type NotchIslandSettings = { enabled: boolean; sounds: boolean; x: number }

export function storedNotchIsland(stored: StoredNotchIsland | undefined): NotchIslandSettings {
    const x = typeof stored?.x === 'number' && Number.isFinite(stored.x) ? clamp01(stored.x) : 0.5
    return { enabled: stored?.enabled !== false, sounds: stored?.sounds !== false, x }
}

// What the screen helper answers to `screens`: each display's id and its notch, null without one.
export function notchesOf(raw: unknown): Map<number, NotchIslandNotch | null> {
    const notches = new Map<number, NotchIslandNotch | null>()
    if (!Array.isArray(raw)) return notches
    for (const screen of raw.slice(0, 32)) {
        if (!screen || typeof screen !== 'object') continue
        const { id, notch } = screen as Record<string, unknown>
        if (typeof id !== 'number' || !Number.isInteger(id)) continue
        notches.set(id, cleanNotch(notch))
    }
    return notches
}

function cleanNotch(raw: unknown): NotchIslandNotch | null {
    if (!raw || typeof raw !== 'object') return null
    const width = Number((raw as Record<string, unknown>).width)
    const height = Number((raw as Record<string, unknown>).height)
    if (!(width > 0 && width < 1000 && height > 0 && height < 200)) return null
    return { width: Math.round(width), height: Math.round(height) }
}

// The screen with a notch (the MacBook's own); without one, the main screen, where the island
// becomes a small bar floating under the top edge.
export function islandDisplay<D extends DisplayLike>(displays: readonly D[], primary: D, notches: ReadonlyMap<number, NotchIslandNotch | null>): { display: D; notch: NotchIslandNotch | null } {
    const notched = displays.find((display) => notches.get(display.id))
    return notched ? { display: notched, notch: notches.get(notched.id) ?? null } : { display: primary, notch: null }
}

export function islandBounds(bounds: Area, notch: NotchIslandNotch | null): Area {
    const width = notch ? Math.min(ISLAND_WINDOW_WIDTH, bounds.width) : bounds.width
    return { x: Math.round(bounds.x + (bounds.width - width) / 2), y: bounds.y, width, height: Math.min(ISLAND_WINDOW_HEIGHT, bounds.height) }
}
