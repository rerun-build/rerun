import { setBestEffortReporter, type Inbox, type InboxItem, type InboxMention, type SystemMessage } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'

import { forgetHub } from '@/data/hub-store'
import { clearLocalCache } from '@/data/local-cache'
import { BURST_MS } from '@/data/useLiveReload'
import { realtime } from '@/test/realtime'

import { InboxProvider, useInbox } from './InboxProvider'

const mockFetchInbox = jest.fn<Promise<Inbox>, []>()
const mockMarkInboxRead = jest.fn<Promise<void>, [unknown, string[] | 'all']>()
const mockFetchSystemMessages = jest.fn<Promise<SystemMessage[]>, []>()
const mockFetchInboxMentions = jest.fn<Promise<InboxMention[]>, []>()
const mockFetchBoardAgents = jest.fn<Promise<{ id: string }[]>, []>()

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/api/board', () => ({ fetchBoardAgents: () => mockFetchBoardAgents() }))
jest.mock('@/api/inbox', () => ({ fetchInbox: () => mockFetchInbox(), fetchInboxMentions: () => mockFetchInboxMentions(), fetchSystemMessages: () => mockFetchSystemMessages(), markInboxRead: (caller: unknown, ids: string[] | 'all') => mockMarkInboxRead(caller, ids) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't', user: { id: 'u1' } }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))
jest.mock('@/auth/supabase', () => ({ supabase: require('@/test/realtime').fakeSupabase }))
jest.mock('@/notifications/push', () => ({ setBadge: async () => {} }))

const item = (id: string): InboxItem => ({ id, sessionId: `s-${id}`, sessionIds: [`s-${id}`], agentId: 'a1', agentName: 'Scout', status: 'done', title: id, message: null, updatedAt: '2026-11-19T09:00:00Z', count: 1 })
const inboxWith = (...items: InboxItem[]): Inbox => ({ items, running: 0 })
const wrapper = ({ children }: { children: ReactNode }) => <InboxProvider>{children}</InboxProvider>
const sessionsHeard = () =>
    realtime
        .live()
        .flatMap(channel => channel.bindings)
        .filter(binding => binding.table === 'sessions' && binding.event === '*')
        .map(binding => binding.filter)
        .sort()

describe('InboxProvider', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        clearLocalCache()
        forgetHub()
        realtime.reset()
        mockFetchInbox.mockReset()
        mockMarkInboxRead.mockReset()
        mockFetchSystemMessages.mockReset()
        mockFetchSystemMessages.mockResolvedValue([])
        mockFetchInboxMentions.mockReset()
        mockFetchInboxMentions.mockResolvedValue([])
        mockFetchBoardAgents.mockReset()
        mockFetchBoardAgents.mockResolvedValue([{ id: 'a2' }, { id: 'a1' }])
    })
    afterEach(() => jest.useRealTimers())

    it('reads once for a read marked and its echo through Realtime', async () => {
        mockFetchInbox.mockResolvedValueOnce(inboxWith(item('one'), item('two'))).mockResolvedValue(inboxWith(item('two')))
        mockMarkInboxRead.mockResolvedValue()
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        expect(mockFetchInbox).toHaveBeenCalledTimes(1)

        await act(async () => result.current.state === 'ready' && result.current.markRead([result.current.items[0]]))
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['two'])
        await act(async () => realtime.change('session_reads'))
        await act(async () => jest.advanceTimersByTime(BURST_MS))

        expect(mockMarkInboxRead).toHaveBeenCalledWith(expect.anything(), ['s-one'])
        expect(mockFetchInbox).toHaveBeenCalledTimes(2)
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['two'])
    })

    it('shows the rows again when the write fails', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one'), item('two')))
        mockMarkInboxRead.mockRejectedValue(new Error('offline'))
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})

        await act(async () => result.current.state === 'ready' && result.current.markRead([result.current.items[0]]))
        await act(async () => jest.advanceTimersByTime(BURST_MS))

        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['one', 'two'])
    })

    it('hears the sessions of its coworkers and its own with the Chief of Staff, never the whole table', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        expect(sessionsHeard()).toEqual(['agent_id=in.(a1,a2)', 'owner_user_id=eq.u1'])
    })

    // The coworkers are read when the app opens: one created since would go unnamed, and its sessions unheard.
    it('names a coworker created while the app is open', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        mockFetchBoardAgents.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }])

        await act(async () => realtime.change('agents'))
        await act(async () => {})

        expect(sessionsHeard()).toEqual(['agent_id=in.(a1,a2,a3)', 'owner_user_id=eq.u1'])
    })

    // Realtime sends every delete of `sessions`, in every workspace, with only an id.
    it('reads again for a conversation of its inbox that goes, not for one of another workspace', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        const reads = mockFetchInbox.mock.calls.length

        await act(async () => realtime.deleted('sessions', 'elsewhere'))
        await act(async () => jest.advanceTimersByTime(BURST_MS))
        expect(mockFetchInbox).toHaveBeenCalledTimes(reads)

        await act(async () => realtime.deleted('sessions', 's-one'))
        await act(async () => jest.advanceTimersByTime(BURST_MS))
        expect(mockFetchInbox).toHaveBeenCalledTimes(reads + 1)
    })

    it('reads once for a burst of Realtime changes', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        await act(async () => {
            realtime.change('sessions')
            realtime.change('notifications')
            realtime.change('sessions')
        })
        await act(async () => jest.advanceTimersByTime(BURST_MS))
        expect(mockFetchInbox).toHaveBeenCalledTimes(2)
    })

    it('lists a message of the team beside the conversations, and closes it by its own id', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        mockFetchSystemMessages.mockResolvedValue([{ id: 'n-1', title: 'Shipped', message: 'It is there.', action: null, createdAt: '2026-12-30T10:00:00Z' }])
        mockMarkInboxRead.mockResolvedValue()
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['system:n-1', 'one'])

        await act(async () => result.current.state === 'ready' && result.current.markRead([result.current.items[0]]))
        expect(mockMarkInboxRead).toHaveBeenCalledWith(expect.anything(), ['system:n-1'])
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['one'])
    })

    it('keeps the inbox when the mentions cannot be read, and reports it', async () => {
        const reporter = jest.fn()
        setBestEffortReporter(reporter)
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        mockFetchInboxMentions.mockRejectedValue(new Error('offline'))
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        setBestEffortReporter(null)
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['one'])
        expect(reporter).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }), 'mobile.inbox.mentions', undefined)
    })

    // A hub older than the messages of the team answers 404.
    it('keeps the inbox when the messages of the team cannot be read', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one')))
        mockFetchSystemMessages.mockRejectedValue(new Error('404'))
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})
        expect(result.current.state === 'ready' && result.current.items.map(i => i.id)).toEqual(['one'])
    })
})
