// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Read = { data: { origin_agent_id: string | null; origin: { kind: string } | null } | null }

const reads = vi.hoisted(() => new Map<string, Promise<unknown>>())
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingleWithJoins: vi.fn((_client: unknown, _table: string, _columns: unknown, _joins: unknown, { id }: { id: string }) => reads.get(id)) }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { useBoardStore } = await import('@/stores/board.store')
const { useForemanStore } = await import('@/stores/foreman.store')
const { useConversationOpener } = await import('./useConversationOpener')

const COS = '5d0c6a52-0f3e-4c1d-9a57-2f1f6d1f7b10'
const LEDGER = 'b7c6d5e4-f3a2-4b1c-8d9e-0f1a2b3c4d5e'

let root: Root
const report = vi.fn()
const seen = () => report.mock.calls.at(-1)?.[0]

function Probe({ sessionId }: { sessionId: string | null }) {
    const opener = useConversationOpener(sessionId)
    useEffect(() => report(opener))
    return null
}

const show = (sessionId: string | null) => act(async () => root.render(createElement(Probe, { sessionId })))
const openedBy = (sessionId: string, id: string | null, kind: string | null) => reads.set(sessionId, Promise.resolve({ data: { origin_agent_id: id, origin: kind ? { kind } : null } } satisfies Read))

describe('useConversationOpener', () => {
    beforeEach(() => {
        reads.clear()
        report.mockClear()
        useBoardStore.setState({ agents: [{ id: LEDGER, name: 'Ledger' }] as never })
        useForemanStore.setState({ name: null })
        root = createRoot(document.createElement('div'))
    })
    afterEach(() => act(() => root.unmount()))

    it('knows the Chief of Staff from its row, under the address its orb is drawn from (RER-1938)', async () => {
        openedBy('s1', COS, 'foreman')
        await show('s1')
        expect(seen()).toEqual({ agentId: 'foreman', name: 'Chief of Staff' })
        act(() => useForemanStore.setState({ name: 'Maya' }))
        expect(seen()).toEqual({ agentId: 'foreman', name: 'Maya' })
    })

    it('names a coworker of the board', async () => {
        openedBy('s1', LEDGER, 'coworker')
        await show('s1')
        expect(seen()).toEqual({ agentId: LEDGER, name: 'Ledger' })
    })

    it('keeps the line for a coworker out of the reader’s reach', async () => {
        openedBy('s1', 'hidden', null)
        await show('s1')
        expect(seen()).toEqual({ agentId: 'hidden', name: 'another coworker' })
    })

    it('says nothing of a conversation a person opened, nor of one with no row yet', async () => {
        openedBy('s1', null, null)
        await show('s1')
        expect(seen()).toBeNull()
        await show(null)
        expect(seen()).toBeNull()
    })

    it('ignores the answer of the conversation left meanwhile', async () => {
        let answer: (read: Read) => void = () => {}
        reads.set('slow', new Promise<Read>(resolve => (answer = resolve)))
        openedBy('s1', LEDGER, 'coworker')
        openedBy('s2', null, null)
        await show('s1')
        await show('slow')
        expect(seen()).toBeNull()
        await show('s2')
        await act(async () => answer({ data: { origin_agent_id: LEDGER, origin: { kind: 'coworker' } } }))
        expect(seen()).toBeNull()
    })
})
