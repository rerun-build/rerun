// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTabSignals } from './useTabSignals'

vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({}) }))
vi.mock('@/lib/brand/icons', () => ({ appIconUrl: () => 'data:,' }))
vi.mock('@/lib/desktop-shell/client', () => ({ desktopShell: () => null }))

function Tab({ count }: { count: number }) {
    useTabSignals(count)
    return null
}

let root: Root

const wait = (count: number) => act(async () => root.render(createElement(Tab, { count })))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.createElement('div'))
})

afterEach(() => act(async () => root.unmount()))

describe('the title of the tab holds one count of what waits for you (RER-2163)', () => {
    it('replaces its own count, and takes it off once nothing waits or the screen goes away', async () => {
        document.title = 'Dashboard | Rerun'
        await wait(3)
        expect(document.title).toBe('(3) Dashboard | Rerun')
        await wait(120)
        expect(document.title).toBe('(99+) Dashboard | Rerun')
        await wait(0)
        expect(document.title).toBe('Dashboard | Rerun')
        await wait(2)
        await act(async () => root.unmount())
        expect(document.title).toBe('Dashboard | Rerun')
    })

    it('does not pile up with the unread count the support chat writes in the same title', async () => {
        document.title = '💬2 - Dashboard | Rerun'
        await wait(3)
        expect(document.title).toBe('(3) Dashboard | Rerun')
        document.title = `💬1 - ${document.title}`
        await wait(4)
        expect(document.title).toBe('(4) Dashboard | Rerun')
        document.title = `💬1 - ${document.title}`
        await wait(0)
        expect(document.title).toBe('Dashboard | Rerun')
    })

    it('cleans a title where the counts have already piled up', async () => {
        document.title = '💬1 - (4) 💬1 - (3) 💬2 - Dashboard | Rerun'
        await wait(5)
        expect(document.title).toBe('(5) Dashboard | Rerun')
    })
})
