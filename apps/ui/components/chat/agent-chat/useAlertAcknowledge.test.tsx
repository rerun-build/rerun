// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement as h, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAlertAcknowledge } from './useAlertAcknowledge'

const actions = vi.hoisted(() => ({
    acknowledgeSessionAlertAction: vi.fn(async () => {}),
    runHeldMessageAction: vi.fn(async (): Promise<{ ok: true; ran: boolean; runId: string | null } | { ok: false; code: string }> => ({ ok: true, ran: true, runId: 'run-7' })),
}))

vi.mock('@/app/api/_actions/session.actions', () => actions)
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'refused' }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: async () => ({ data: { updated_at: '2026-12-22T19:36:00Z' } }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HELD: UIMessage[] = [{ id: 'm1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'call-1', state: 'output-available', input: { kind: 'info', message: 'A message was held' }, output: {} } as never] }]

type Hook = ReturnType<typeof useAlertAcknowledge>
let root: Root
const seen: { hook: Hook | null } = { hook: null }

function Harness(props: Parameters<typeof useAlertAcknowledge>[0]) {
    const hook = useAlertAcknowledge(props)
    useEffect(() => {
        seen.hook = hook
    })
    return null
}

beforeEach(() => {
    root = createRoot(document.createElement('div'))
})
afterEach(() => {
    act(() => root.unmount())
    vi.clearAllMocks()
})

describe('useAlertAcknowledge, running a held message anyway', () => {
    it('hands the run it started to a chat that follows it itself, as the Chief of Staff does (RER-1633)', async () => {
        const onRunStarted = vi.fn()
        const onSessionStatusChange = vi.fn()
        act(() => root.render(h(Harness, { sessionId: 's1', alertPending: true, messages: HELD, onRunStarted, onSessionStatusChange })))
        await act(() => seen.hook!.runHeldAnyway())
        expect(actions.runHeldMessageAction).toHaveBeenCalledWith('s1')
        expect(onSessionStatusChange).toHaveBeenCalledWith('s1', 'working')
        expect(onRunStarted).toHaveBeenCalledWith('run-7')
    })

    it('starts nothing to follow when the message was already run or read', async () => {
        actions.runHeldMessageAction.mockResolvedValueOnce({ ok: true, ran: false, runId: null })
        const onRunStarted = vi.fn()
        const onSessionStatusChange = vi.fn()
        act(() => root.render(h(Harness, { sessionId: 's1', alertPending: true, messages: HELD, onRunStarted, onSessionStatusChange })))
        await act(() => seen.hook!.runHeldAnyway())
        expect(onSessionStatusChange).toHaveBeenCalledWith('s1', 'idle')
        expect(onRunStarted).not.toHaveBeenCalled()
    })

    it('follows nothing when the engine refused the run', async () => {
        actions.runHeldMessageAction.mockResolvedValueOnce({ ok: false, code: 'coworkerStillWorking' })
        const onRunStarted = vi.fn()
        act(() => root.render(h(Harness, { sessionId: 's1', alertPending: true, messages: HELD, onRunStarted })))
        await act(() => seen.hook!.runHeldAnyway())
        expect(onRunStarted).not.toHaveBeenCalled()
    })
})
