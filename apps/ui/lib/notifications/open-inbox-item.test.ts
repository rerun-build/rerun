import { beforeEach, describe, expect, it, vi } from 'vitest'

const board = vi.hoisted(() => ({ markSessionsHandled: vi.fn() }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: { getState: () => board } }))
vi.mock('@/lib/foreman-open', () => ({ rememberForemanOpen: vi.fn() }))
vi.mock('@/lib/foreman-layout', () => ({ rememberForemanPlacement: vi.fn() }))
vi.mock('@/app/api/_actions/system-messages.actions', () => ({ markSystemMessagesReadAction: vi.fn(async () => {}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn() }))

import type { UnseenRun } from '@/lib/notifications/unseen-runs'
import { selectForemanInThread, useForemanStore } from '@/stores/foreman.store'
import { useMentionsStore } from '@/stores/mentions.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { InboxItem } from '@/hooks/useInboxItems'
import type { WaitingMention } from '@/lib/notifications/mention'

import { markInboxItemsRead, openFromNumber, openInboxItem, showForemanConversation } from './open-inbox-item'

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

// RER-1773: « Mark as read » on a row and the menu at the top of Needs you put rows aside without an answer.
describe('markInboxItemsRead', () => {
    const markSeen = vi.fn()
    const markRead = vi.fn()
    beforeEach(() => {
        useUnseenRunsStore.setState({ markSeen })
        useMentionsStore.setState({ markRead })
    })

    const item = (id: string, patch: Partial<InboxItem> = {}): InboxItem => ({ id, agentId: 'scout', agentName: 'Scout', engineSessionId: null, status: 'awaiting_connector', title: id, message: null, updatedAt: null, ...patch }) as InboxItem
    const mention = { id: 'm-1' } as WaitingMention

    it('puts each kind of row aside where it lives', () => {
        markInboxItemsRead([item('request'), item('chief', { agentId: 'foreman' }), item('mention:m-1', { status: 'mentioned', mention }), item('done:task', { status: 'done', sessionIds: ['run-1', 'run-2'] })])
        expect(board.markSessionsHandled).toHaveBeenCalledWith(['request', 'chief'], undefined)
        expect(markRead).toHaveBeenCalledWith(['m-1'])
        expect(markSeen).toHaveBeenCalledWith(['run-1', 'run-2'])
    })

    it('passes on the statuses that may still be put aside', () => {
        const informative = new Set(['error'] as const)
        markInboxItemsRead([item('error', { status: 'error' })], informative)
        expect(board.markSessionsHandled).toHaveBeenCalledWith(['error'], informative)
    })

    it('writes nothing for a kind it was not handed', () => {
        markInboxItemsRead([item('mention:m-1', { status: 'mentioned', mention })])
        expect(board.markSessionsHandled).not.toHaveBeenCalled()
        expect(markSeen).not.toHaveBeenCalled()
    })
})

describe('a message of the team', () => {
    const systemMessage = { id: 'sys-1', title: 'Shipped', message: 'It is there.', action: null, createdAt: '2026-12-30T10:00:00.000Z' }
    const row = { id: 'system:sys-1', agentId: '', systemMessage }

    beforeEach(() => useSystemMessagesStore.setState({ messages: [systemMessage], opened: null }))

    it('opens whole without being read', () => {
        openInboxItem(row)
        expect(useSystemMessagesStore.getState()).toMatchObject({ opened: systemMessage, messages: [systemMessage] })
    })

    it('leaves the list once marked read, and is never taken for a conversation', () => {
        markInboxItemsRead([row])
        expect(useSystemMessagesStore.getState().messages).toEqual([])
        expect(board.markSessionsHandled).not.toHaveBeenCalled()
    })
})
