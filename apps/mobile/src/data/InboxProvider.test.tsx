import type { Inbox, InboxItem } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'

import { forgetHub } from '@/data/hub-store'
import { clearLocalCache } from '@/data/local-cache'
import { BURST_MS } from '@/data/useLiveReload'
import { realtime } from '@/test/realtime'

import { InboxProvider, useInbox } from './InboxProvider'

const mockFetchInbox = jest.fn<Promise<Inbox>, []>()
const mockMarkInboxRead = jest.fn<Promise<void>, [unknown, string[] | 'all']>()
const mockFetchBoardAgents = jest.fn<Promise<{ id: string }[]>, []>()

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/api/board', () => ({ fetchBoardAgents: () => mockFetchBoardAgents() }))
jest.mock('@/api/inbox', () => ({ fetchInbox: () => mockFetchInbox(), fetchInboxMentions: async () => [], markInboxRead: (caller: unknown, ids: string[] | 'all') => mockMarkInboxRead(caller, ids) }))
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

    it('clears the whole inbox on the hub, not only the rows read', async () => {
        mockFetchInbox.mockResolvedValue(inboxWith(item('one'), { ...item('ask'), status: 'awaiting_approval' }))
        mockMarkInboxRead.mockResolvedValue()
        const { result } = await renderHook(() => useInbox(), { wrapper })
        await act(async () => {})

        await act(async () => result.current.clearAll())

        expect(mockMarkInboxRead).toHaveBeenCalledWith(expect.anything(), 'all')
        expect(result.current.state === 'ready' && result.current.items).toEqual([])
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
})
