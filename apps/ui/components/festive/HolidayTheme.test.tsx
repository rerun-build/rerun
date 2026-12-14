// @vitest-environment happy-dom
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HolidayTheme } from '@/components/festive/HolidayTheme'
import { setHolidayTheme } from '@/lib/festive/holiday-theme'

const HAT = /hat-red|#dc2626/

let container: HTMLDivElement
let root: Root

async function renderTheme(snow: boolean) {
    await act(async () => root.render(<HolidayTheme snow={snow}><AgentBuddy agentId="scout" size={64} /></HolidayTheme>))
}

const snowing = () => container.querySelector('.snowfall') !== null

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['Date'] })
    localStorage.clear()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
})

describe('HolidayTheme', () => {
    it('dresses the coworkers and lets the snow fall during the season', async () => {
        vi.setSystemTime(new Date(2026, 11, 14, 10))
        await renderTheme(true)
        expect(container.innerHTML).toMatch(HAT)
        expect(snowing()).toBe(true)
    })

    it('leaves the snow to the main window', async () => {
        vi.setSystemTime(new Date(2026, 11, 14, 10))
        await renderTheme(false)
        expect(container.innerHTML).toMatch(HAT)
        expect(snowing()).toBe(false)
    })

    it('shows nothing out of the season', async () => {
        vi.setSystemTime(new Date(2027, 0, 7, 10))
        await renderTheme(true)
        expect(container.innerHTML).not.toMatch(HAT)
        expect(snowing()).toBe(false)
    })

    it('takes everything away at once when switched off, and puts it back when switched on', async () => {
        vi.setSystemTime(new Date(2026, 11, 24, 10))
        await renderTheme(true)
        await act(async () => setHolidayTheme(false))
        expect(container.innerHTML).not.toMatch(HAT)
        expect(snowing()).toBe(false)
        expect(localStorage.getItem('rerun.holiday-theme')).toBe('off')

        await act(async () => setHolidayTheme(true))
        expect(container.innerHTML).toMatch(HAT)
        expect(snowing()).toBe(true)
    })
})
