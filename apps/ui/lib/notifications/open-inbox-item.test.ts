import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/stores/board.store', () => ({ useBoardStore: { getState: () => ({}) } }))
vi.mock('@/lib/foreman-open', () => ({ rememberForemanOpen: vi.fn() }))
vi.mock('@/lib/foreman-layout', () => ({ rememberForemanPlacement: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn() }))

import type { UnseenRun } from '@/lib/notifications/unseen-runs'
import { selectForemanInThread, useForemanStore } from '@/stores/foreman.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { openFromNumber, showForemanConversation } from './open-inbox-item'

const INITIAL = useForemanStore.getState()

function rowKind(kind: 'general' | 'thread' | null) {
    vi.mocked(selectMaybeSingle).mockResolvedValue({ data: kind ? { kind } : null, error: kind ? null : { message: 'down' } } as never)
}

beforeEach(() => {
    vi.clearAllMocks()
    useForemanStore.setState({ ...INITIAL, surface: 'engine' }, true)
})

// RER-927: the Chief of Staff's tile opens its newest result, which can be in General, whose id the
// column has not learnt yet.
describe('showForemanConversation', () => {
    it('opens the General row as General, not as a thread beside it', async () => {
        rowKind('general')
        await showForemanConversation('row-general')
        expect(selectForemanInThread(useForemanStore.getState())).toBe(false)
    })

    it('opens a thread as a thread', async () => {
        rowKind('thread')
        await showForemanConversation('row-thread')
        expect(useForemanStore.getState().sessionId).toBe('row-thread')
        expect(selectForemanInThread(useForemanStore.getState())).toBe(true)
    })

    it('opens a row it cannot read as a thread, as before', async () => {
        rowKind(null)
        await showForemanConversation('row-unknown')
        expect(useForemanStore.getState().sessionId).toBe('row-unknown')
    })

    it('reads nothing for the General it already knows', async () => {
        const { generalId } = useForemanStore.getState()
        await showForemanConversation(generalId)
        expect(selectMaybeSingle).not.toHaveBeenCalled()
        expect(selectForemanInThread(useForemanStore.getState())).toBe(false)
    })
})

const run = (session_id: string, source: UnseenRun['source'], agent_id = 'scout'): UnseenRun => ({
    session_id,
    agent_id,
    source,
    title: session_id,
    slug: null,
    message: 'Done.',
    last_at: '2026-12-11T10:00:00Z',
    run_count: 1,
    automation_name: null,
})

// RER-1040: a routine or a webhook runs without anyone, and its conversation never becomes a tab of its
// own by a click on the coworker's number. An `api` conversation is a person's (Slack, MCP): it opens.
describe('openFromNumber', () => {
    const markSeen = vi.fn()
    const showGeneral = vi.fn()
    beforeEach(() => useUnseenRunsStore.setState({ markSeen }))

    it.each<UnseenRun['source']>(['schedule', 'trigger'])('opens General for a %s run, and reads the automated runs of that coworker', source => {
        const runs = [run('newest', source), run('other-coworker', 'schedule', 'atlas'), run('webhook', 'trigger'), run('chat', 'dashboard'), run('slack', 'api')]
        expect(openFromNumber('scout', runs, showGeneral)).toBeNull()
        expect(showGeneral).toHaveBeenCalledOnce()
        expect(markSeen).toHaveBeenCalledWith(['newest', 'webhook'])
    })

    it.each<UnseenRun['source']>(['dashboard', 'agent', 'delegate', 'api'])('opens the newest conversation when it is a %s one, as before', source => {
        const runs = [run('newest', source), run('routine', 'schedule')]
        expect(openFromNumber('scout', runs, showGeneral)?.session_id).toBe('newest')
        expect(showGeneral).not.toHaveBeenCalled()
        expect(markSeen).not.toHaveBeenCalled()
    })

    it('does nothing for a coworker its number does not count', () => {
        expect(openFromNumber('scout', [run('elsewhere', 'schedule', 'atlas')], showGeneral)).toBeNull()
        expect(showGeneral).not.toHaveBeenCalled()
        expect(markSeen).not.toHaveBeenCalled()
    })
})
