// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = vi.hoisted(() => ({ row: null as { limit_resumes_at: string | null } | null }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn(async () => ({ data: read.row, error: null })) }))

const { useBoardStore } = await import('@/stores/board.store')
const { useSessionLimitPause } = await import('./useSessionLimitPause')

let root: Root | null = null
let container: HTMLElement | null = null
const onResumed = vi.fn()
const report = vi.fn()
const seen = () => report.mock.calls.at(-1)?.[0]

function Probe({ sessionId, enabled }: { sessionId: string; enabled: boolean }) {
    const resumesAt = useSessionLimitPause(sessionId, enabled, onResumed)
    useEffect(() => report(resumesAt))
    return null
}

async function render(sessionId: string, enabled = true) {
    await act(async () => root!.render(createElement(Probe, { sessionId, enabled })))
}

const board = (limitResumesAt: string | null | undefined, status: 'idle' | 'error' = 'idle') => act(() => useBoardStore.setState({ sessions: [{ id: 's1', agentId: 'a1', originAgentId: null, status, limitResumesAt }] }))

describe('useSessionLimitPause', () => {
    beforeEach(() => {
        read.row = null
        onResumed.mockClear()
        report.mockClear()
        useBoardStore.setState({ sessions: [] })
        container = document.createElement('div')
        document.body.appendChild(container)
        root = createRoot(container)
    })
    afterEach(() => {
        act(() => root?.unmount())
        root = null
        container?.remove()
    })

    it('follows the pause the board hears of, and tells once it is lifted', async () => {
        board('2026-12-04T16:40:00.000Z')
        await render('s1')
        expect(seen()).toBe('2026-12-04T16:40:00.000Z')

        board(null)
        await render('s1')
        expect(seen()).toBeNull()
        expect(onResumed).toHaveBeenCalledTimes(1)
    })

    it('reads the row once when the board does not hold the conversation, and only for a usage limit', async () => {
        read.row = { limit_resumes_at: '2026-12-04T16:40:00.000Z' }
        await render('s1', false)
        expect(seen()).toBeNull()

        await render('s1', true)
        expect(seen()).toBe('2026-12-04T16:40:00.000Z')

        board(null)
        await render('s1')
        expect(onResumed).toHaveBeenCalledTimes(1)
    })

    it('keeps the limit when the pause ends on it after all', async () => {
        board('2026-12-04T16:40:00.000Z')
        await render('s1')

        board(null, 'error')
        await render('s1')
        expect(seen()).toBeNull()
        expect(onResumed).not.toHaveBeenCalled()
    })

    it('says nothing is lifted when another conversation opens', async () => {
        board('2026-12-04T16:40:00.000Z')
        await render('s1')
        await render('s2')
        expect(seen()).toBeNull()
        expect(onResumed).not.toHaveBeenCalled()
    })
})
