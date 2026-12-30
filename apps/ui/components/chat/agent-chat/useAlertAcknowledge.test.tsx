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

const HELD: UIMessage[] = [{ id: 'm1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'call-1', state: 'output-available', input: { kind: 'info', message: 'A message was held', held: true }, output: {} } as never] }]
const headsUp = (toolCallId: string): UIMessage[] => [{ id: `m-${toolCallId}`, role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId, state: 'output-available', input: { kind: 'info', message: 'The digest is ready' }, output: {} } as never] }]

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

describe('useAlertAcknowledge, a heads-up in front of the person (RER-1899)', () => {
    const show = (props: Partial<Parameters<typeof useAlertAcknowledge>[0]>) => act(() => root.render(h(Harness, { sessionId: 's1', alertPending: true, messages: headsUp('call-1'), settled: true, ...props })))

    it('is read where it was said, once, and never pinned', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen })
        expect(seen.hook!.pendingAlert).toBeNull()
        expect(onAlertSeen).toHaveBeenCalledTimes(1)
        show({ onAlertSeen, alertPending: false })
        show({ onAlertSeen })
        expect(onAlertSeen).toHaveBeenCalledTimes(1)
    })

    it('is read again when the coworker speaks up anew', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen })
        show({ onAlertSeen, alertPending: false })
        show({ onAlertSeen, messages: [...headsUp('call-1'), ...headsUp('call-2')] })
        expect(onAlertSeen).toHaveBeenCalledTimes(2)
    })

    it('waits for the person to come back to it', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen: undefined })
        expect(seen.hook!.pendingAlert).toBeNull()
        show({ onAlertSeen })
        expect(onAlertSeen).toHaveBeenCalledTimes(1)
    })

    it('waits for the history and for the run under way', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen, messages: [], settled: false })
        expect(seen.hook!.pendingAlert).toBeNull()
        show({ onAlertSeen, settled: false })
        expect(onAlertSeen).not.toHaveBeenCalled()
    })

    it('stays pinned when the transcript no longer shows it, and is only read by hand', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen, messages: [] })
        expect(seen.hook!.pendingAlert).toMatchObject({ toolCallId: null, held: false })
        expect(onAlertSeen).not.toHaveBeenCalled()
    })

    it('stays pinned when the only one in the thread is of an earlier turn', () => {
        const onAlertSeen = vi.fn()
        const thanked: UIMessage[] = [
            { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Thanks' }] },
            { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'You are welcome' }] },
        ]
        show({ onAlertSeen, messages: [...headsUp('call-1'), ...thanked] })
        expect(seen.hook!.pendingAlert).toMatchObject({ toolCallId: null, held: false })
        expect(onAlertSeen).not.toHaveBeenCalled()
    })

    it('leaves a message held back pinned, a run under way included', () => {
        const onAlertSeen = vi.fn()
        show({ onAlertSeen, messages: HELD })
        expect(seen.hook!.pendingAlert).toMatchObject({ held: true })
        show({ onAlertSeen, messages: HELD, settled: false })
        expect(seen.hook!.pendingAlert).toMatchObject({ held: true })
        expect(onAlertSeen).not.toHaveBeenCalled()
    })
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
