// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isGeneralTab, useSessionTabs } from '@/hooks/useSessionTabs'
import { forgetLastKnown } from '@/lib/reads/last-known'

import { useGeneralLookup } from './useGeneralLookup'

const hub = vi.hoisted(() => ({ fetchGeneralSession: vi.fn() }))
vi.mock('@/lib/chat/session-snapshot', () => hub)

let root: Root | null = null
let drawn: { generalId: string | null; lookedUp: boolean; restarts: number }[] = []

function Panel() {
    const { tabs, setGeneralSessionId, startGeneralOver } = useSessionTabs('scout')
    const generalId = isGeneralTab(tabs[0]) ? tabs[0].id : null
    const { lookedUp } = useGeneralLookup({ agentId: 'scout', generalId, setGeneralSessionId, startGeneralOver })
    drawn.push({ generalId, lookedUp, restarts: tabs[0].restarts ?? 0 })
    return h('p', null, generalId ?? 'none')
}

const open = async () => {
    drawn = []
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(h(Panel)))
}
const leave = () => act(() => root!.unmount())
const last = () => drawn.at(-1)!
const general = () => last().generalId

describe('useGeneralLookup', () => {
    beforeEach(() => {
        ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
        localStorage.clear()
        forgetLastKnown()
        hub.fetchGeneralSession.mockReset().mockResolvedValue({ id: 'general-1', engineSessionId: 'engine-1' })
    })
    afterEach(() => leave())

    it('opens the General known from last time without waiting for its read', async () => {
        await open()
        expect(general()).toBe('general-1')
        leave()

        hub.fetchGeneralSession.mockReturnValue(new Promise(() => {}))
        await open()
        expect(general()).toBe('general-1')
        expect(last().lookedUp).toBe(false)
    })

    it('moves to the one that took its place meanwhile', async () => {
        await open()
        leave()
        hub.fetchGeneralSession.mockResolvedValue({ id: 'general-2', engineSessionId: 'engine-2' })
        await open()
        expect(general()).toBe('general-2')
        expect(last().restarts).toBe(1)
    })

    it('stays on it when the read fails, and forgets it once the hub has none', async () => {
        await open()
        leave()
        hub.fetchGeneralSession.mockRejectedValue(new Error('general: 503'))
        await open()
        expect(general()).toBe('general-1')
        leave()

        hub.fetchGeneralSession.mockResolvedValue(null)
        await open()
        expect(general()).toBeNull()
        leave()
        hub.fetchGeneralSession.mockReturnValue(new Promise(() => {}))
        await open()
        expect(general()).toBeNull()
    })
})
