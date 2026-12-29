// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { revealSelectedMessage } from './revealSelectedMessage'

const CHAT = { top: 50, height: 500 }
const BAR_HEIGHT = 80

afterEach(() => {
    document.body.innerHTML = ''
})

// happy-dom lays nothing out: a chat of 500px, scrolled so that the bar of the message starts at `barTop`.
function scrolledTo({ rowHeight, barTop }: { rowHeight: number; barTop: number }) {
    document.body.innerHTML = '<div style="overflow-y: auto"><div data-message-id="m1"><div data-message-actions>👍</div><div data-message-actions data-message-bar></div></div></div>'
    const area = document.body.firstElementChild as HTMLElement
    const row = area.firstElementChild as HTMLElement
    const bar = row.lastElementChild as HTMLElement
    Object.defineProperties(area, { clientHeight: { value: CHAT.height }, scrollHeight: { value: 2000 } })
    Object.defineProperty(row, 'offsetHeight', { value: rowHeight })
    area.getBoundingClientRect = () => new DOMRect(0, CHAT.top, 400, CHAT.height)
    bar.getBoundingClientRect = () => new DOMRect(0, barTop, 266, BAR_HEIGHT)
    row.scrollIntoView = vi.fn()
    bar.scrollIntoView = vi.fn()
    revealSelectedMessage(row)
    return { row: row.scrollIntoView, bar: bar.scrollIntoView }
}

describe('revealSelectedMessage', () => {
    it('shows the whole message when the chat has room for it', () => {
        const scrolled = scrolledTo({ rowHeight: 200, barTop: 540 })
        expect(scrolled.row).toHaveBeenCalledOnce()
        expect(scrolled.bar).not.toHaveBeenCalled()
    })

    it('brings up the bar of a message taller than the chat, cut or just under its edge', () => {
        for (const barTop of [500, 562]) {
            const scrolled = scrolledTo({ rowHeight: 950, barTop })
            expect(scrolled.bar).toHaveBeenCalledOnce()
            expect(scrolled.row).not.toHaveBeenCalled()
        }
    })

    it('does not jump to the end of a long message selected further up', () => {
        expect(scrolledTo({ rowHeight: 3000, barTop: 1800 }).bar).not.toHaveBeenCalled()
    })
})
