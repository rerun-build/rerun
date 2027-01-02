import { siteOf } from '@rerun/contracts'
import { create } from 'zustand'

import type { PublishedAccess } from '@/lib/published/access'

// The windows of Rerun's browser (RER-1163): one per link, piled on one another over the app, kept
// while the person moves from a conversation or a coworker to another. Not persisted: a reload of the
// app closes them.
//
// - `published`: a page the workspace published, framed with the member's ticket.
// - `link`: a site from the chat, framed as it is when it lets other apps show it.
// - `shell`: the desktop app's own browser, laid by the shell over the window's box. The shell has
//   one such page at a time.
type BrowserWindowKind = 'published' | 'link' | 'shell'

export type BrowserWindowEntry = {
    id: string
    kind: BrowserWindowKind
    // What the window shows: for a link, where its redirects landed.
    url: string
    // The link as it was clicked: the window's key, and what is probed again on reload.
    href?: string
    title: string
    slug?: string
    access?: PublishedAccess
    src: string | null
    blocked?: boolean
    // When the page was last published, to tell a republication from a card drawn again.
    updatedAt?: string
    updated?: boolean
    canGoBack?: boolean
    canGoForward?: boolean
    reloadKey: number
    minimized: boolean
    z: number
    // Its place in the pile when it opened: each window sits a step further than the one before.
    slot: number
}

const MAX_BROWSER_WINDOWS = 5

type OpenPublished = { slug: string; url: string; title: string; access?: PublishedAccess; updatedAt?: string }

type BrowserWindowsState = {
    windows: BrowserWindowEntry[]
    // Where the one window of the chat's files sits among them, null while it is closed. What it shows
    // stays with its host (FileWindowHost).
    fileWindow: { z: number; slot: number } | null
    topZ: number
    openPublished: (page: OpenPublished) => void
    openLink: (url: string, title?: string) => void
    showShell: (url: string) => void
    focus: (id: string) => void
    close: (id: string) => void
    patch: (id: string, change: Partial<Omit<BrowserWindowEntry, 'id' | 'kind' | 'z' | 'slot' | 'minimized'>>) => void
    setMinimized: (id: string, minimized: boolean) => void
    reload: (id: string) => void
    markUpdated: (slug: string, updatedAt: string) => void
    raiseFileWindow: () => void
    dropFileWindow: () => void
}

export const SHELL_WINDOW_ID = 'shell'

function publishedWindowId(slug: string): string {
    return `published:${slug}`
}

function linkWindowId(url: string): string {
    return `link:${url}`
}

// The lowest free place in the pile, so a window closed in the middle leaves its step to the next one.
function freeSlot(windows: BrowserWindowEntry[], fileWindow: BrowserWindowsState['fileWindow']): number {
    const taken = new Set([...windows, ...(fileWindow ? [fileWindow] : [])].map(entry => entry.slot))
    let slot = 0
    while (taken.has(slot)) slot += 1
    return slot
}

// Past the limit, the window left behind longest goes. Never the desktop app's: the shell would keep
// its page, and no later link would bring a window back for it.
function withRoomForOne(windows: BrowserWindowEntry[]): BrowserWindowEntry[] {
    if (windows.length < MAX_BROWSER_WINDOWS) return windows
    const oldest = windows.filter(entry => entry.id !== SHELL_WINDOW_ID).sort((a, b) => a.z - b.z)[0]
    return windows.filter(entry => entry !== oldest)
}

export const useBrowserWindowsStore = create<BrowserWindowsState>()((set, get) => {
    // Opening again what is already open brings it to the front, unfolded.
    const open = (entry: Omit<BrowserWindowEntry, 'z' | 'slot' | 'reloadKey' | 'minimized'>) => {
        const { windows, topZ, fileWindow } = get()
        const z = topZ + 1
        if (windows.some(existing => existing.id === entry.id)) {
            set({ topZ: z, windows: windows.map(existing => (existing.id === entry.id ? { ...existing, ...entry, url: entry.kind === 'link' ? existing.url : entry.url, src: entry.src ?? existing.src, minimized: false, z } : existing)) })
            return
        }
        const kept = withRoomForOne(windows)
        set({ topZ: z, windows: [...kept, { ...entry, reloadKey: 0, minimized: false, z, slot: freeSlot(kept, fileWindow) }] })
    }

    return {
        windows: [],
        fileWindow: null,
        topZ: 0,
        openPublished: page => open({ id: publishedWindowId(page.slug), kind: 'published', url: page.url, title: page.title, slug: page.slug, access: page.access, updatedAt: page.updatedAt, src: null }),
        openLink: (url, title) => open({ id: linkWindowId(url), kind: 'link', url, href: url, title: title || (siteOf(url) ?? url), src: null }),
        showShell: url => open({ id: SHELL_WINDOW_ID, kind: 'shell', url, title: siteOf(url) ?? url, src: null, canGoBack: false, canGoForward: false }),
        focus: id =>
            set(state => {
                const target = state.windows.find(entry => entry.id === id)
                if (!target || target.z === state.topZ) return state
                const z = state.topZ + 1
                return { topZ: z, windows: state.windows.map(entry => (entry.id === id ? { ...entry, z } : entry)) }
            }),
        close: id => set(state => ({ windows: state.windows.filter(entry => entry.id !== id) })),
        patch: (id, change) => set(state => ({ windows: state.windows.map(entry => (entry.id === id ? { ...entry, ...change } : entry)) })),
        setMinimized: (id, minimized) => set(state => ({ windows: state.windows.map(entry => (entry.id === id ? { ...entry, minimized } : entry)) })),
        reload: id => set(state => ({ windows: state.windows.map(entry => (entry.id === id ? { ...entry, reloadKey: entry.reloadKey + 1 } : entry)) })),
        raiseFileWindow: () =>
            set(state => {
                if (state.fileWindow && state.fileWindow.z === state.topZ) return state
                const z = state.topZ + 1
                return { topZ: z, fileWindow: { z, slot: state.fileWindow?.slot ?? freeSlot(state.windows, null) } }
            }),
        dropFileWindow: () => set({ fileWindow: null }),
        markUpdated: (slug, updatedAt) =>
            set(state => {
                const id = publishedWindowId(slug)
                const target = state.windows.find(entry => entry.id === id)
                if (!target || (target.updatedAt && Date.parse(updatedAt) <= Date.parse(target.updatedAt))) return state
                // A window opened before its page was read learns the date without calling it new.
                const updated = target.updatedAt !== undefined
                return { windows: state.windows.map(entry => (entry.id === id ? { ...entry, updatedAt, updated: updated || entry.updated } : entry)) }
            }),
    }
})
