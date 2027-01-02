import { beforeEach, describe, expect, it } from 'vitest'

import { useBrowserWindowsStore } from './browser-windows.store'

const store = useBrowserWindowsStore.getState

beforeEach(() => useBrowserWindowsStore.setState({ windows: [], hosted: { files: null, terminals: null }, topZ: 0 }))

describe('browser windows', () => {
    it('opens one window per link, a step further each, the newest in front', () => {
        store().openLink('https://example.com/a')
        store().openLink('https://example.com/b')
        const [first, second] = store().windows
        expect(first.title).toBe('example.com')
        expect([first.slot, second.slot]).toEqual([0, 1])
        expect(second.z).toBeGreaterThan(first.z)
    })

    it('brings a link already open to the front instead of opening it twice', () => {
        store().openLink('https://example.com/a')
        store().openLink('https://example.com/b')
        store().openLink('https://example.com/a')
        expect(store().windows).toHaveLength(2)
        expect(store().windows.find(entry => entry.url === 'https://example.com/a')?.z).toBe(store().topZ)
    })

    it('brings a window to the front on focus, and gives a closed slot to the next window', () => {
        store().openLink('https://example.com/a')
        store().openLink('https://example.com/b')
        const first = store().windows[0]
        store().focus(first.id)
        expect(store().windows[0].z).toBe(store().topZ)
        store().close(first.id)
        store().openLink('https://example.com/c')
        expect(store().windows.map(entry => entry.slot).sort()).toEqual([0, 1])
    })

    it('piles the window of the files with the links, each in front in its turn', () => {
        store().openLink('https://example.com/a')
        store().raiseHosted('files')
        expect(store().hosted.files).toEqual({ z: store().topZ, slot: 1 })
        store().openLink('https://example.com/b')
        expect(store().windows[1].slot).toBe(2)
        expect(store().windows[1].z).toBeGreaterThan(store().hosted.files!.z)
        store().raiseHosted('files')
        expect(store().hosted.files).toEqual({ z: store().topZ, slot: 1 })
        store().dropHosted('files')
        store().openLink('https://example.com/c')
        expect(store().windows[2].slot).toBe(1)
    })

    it('closes the window left behind longest past the limit', () => {
        for (let index = 0; index <= 5; index++) store().openLink(`https://example.com/${index}`)
        expect(store().windows).toHaveLength(5)
        expect(store().windows.some(entry => entry.url === 'https://example.com/0')).toBe(false)
    })

    it('calls a published page updated only when it was published again after it opened', () => {
        store().openPublished({ slug: 'deal', url: 'https://deal.rerun.site', title: 'Deal', updatedAt: '2026-12-15T10:00:00Z' })
        store().markUpdated('deal', '2026-12-15T10:00:00Z')
        expect(store().windows[0].updated).toBeUndefined()
        store().markUpdated('deal', '2026-12-15T10:05:00Z')
        expect(store().windows.find(entry => entry.slug === 'deal')).toMatchObject({ updated: true, updatedAt: '2026-12-15T10:05:00Z' })
    })

    it('learns the date of a window opened before its page was read without calling it new', () => {
        store().openPublished({ slug: 'deal', url: 'https://deal.rerun.site', title: 'Deal' })
        store().markUpdated('deal', '2026-12-15T10:00:00Z')
        expect(store().windows[0]).toMatchObject({ updatedAt: '2026-12-15T10:00:00Z', updated: undefined })
    })

    it('unfolds a minimized window opened again, and keeps where its link landed', () => {
        store().openLink('https://example.com/r')
        const id = store().windows[0].id
        store().patch(id, { url: 'https://landed.example/page' })
        store().setMinimized(id, true)
        store().openLink('https://example.com/r')
        expect(store().windows[0]).toMatchObject({ minimized: false, url: 'https://landed.example/page', href: 'https://example.com/r' })
    })

    it('never sends the desktop app page away past the limit', () => {
        store().showShell('https://example.com/shell')
        for (let index = 0; index < 5; index++) store().openLink(`https://example.com/${index}`)
        expect(store().windows).toHaveLength(5)
        expect(store().windows.some(entry => entry.kind === 'shell')).toBe(true)
    })

    it('keeps a single page of the desktop app, replaced by the next link', () => {
        store().showShell('https://example.com/a')
        store().showShell('https://example.com/b')
        expect(store().windows).toHaveLength(1)
        expect(store().windows[0]).toMatchObject({ kind: 'shell', url: 'https://example.com/b' })
    })
})
