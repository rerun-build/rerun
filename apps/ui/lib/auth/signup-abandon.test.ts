import { describe, expect, it, vi } from 'vitest'
import { createLeaveWatcher } from './signup-abandon'

describe('createLeaveWatcher', () => {
    it('reads a tab going to the background on its own as hidden', () => {
        const leave = vi.fn()
        createLeaveWatcher(leave).hidden()
        expect(leave).toHaveBeenCalledWith('hidden')
    })

    it('reads the hidden step of a page unload as leaving the page', () => {
        const leave = vi.fn()
        const watcher = createLeaveWatcher(leave)
        watcher.beforeUnload()
        watcher.hidden()
        expect(leave).toHaveBeenCalledWith('pagehide')
    })

    it('spends the unload flag on the first hidden', () => {
        const leave = vi.fn()
        const watcher = createLeaveWatcher(leave)
        watcher.beforeUnload()
        watcher.hidden()
        watcher.hidden()
        expect(leave.mock.calls).toEqual([['pagehide'], ['hidden']])
    })

    it('drops the unload flag once the page shows again', () => {
        const leave = vi.fn()
        const watcher = createLeaveWatcher(leave)
        watcher.beforeUnload()
        watcher.visible()
        watcher.hidden()
        expect(leave).toHaveBeenCalledWith('hidden')
    })

    it('reads pagehide as leaving the page', () => {
        const leave = vi.fn()
        createLeaveWatcher(leave).pageHide()
        expect(leave).toHaveBeenCalledWith('pagehide')
    })
})
