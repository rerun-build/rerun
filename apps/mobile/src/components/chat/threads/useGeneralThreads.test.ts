import type { Conversation, GeneralThreadPage, SessionSource } from '@rerun/contracts'
import { act, renderHook, waitFor } from '@testing-library/react-native'

import { fetchGeneralThreads } from '@/api/chat'

import { GENERAL_THREAD_PAGE, type ThreadFilter } from './general-threads'
import { useGeneralThreads } from './useGeneralThreads'

jest.mock('@/api/chat', () => ({ fetchGeneralThreads: jest.fn() }))

const fetchPage = jest.mocked(fetchGeneralThreads)
const CALLER = { accessToken: 'token', workspaceId: 1 }

// The `minute`th thread of the day: a later minute is a newer thread.
const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 8, minute)).toISOString()

const conversation = (id: string, minute: number, source: SessionSource): Conversation => ({ id, agentId: 'a', engineSessionId: `engine-${id}`, title: id, status: 'idle', source, updatedAt: at(minute), originAgentName: null, kind: 'thread', createdAt: at(minute) })

const hubThread = (id: string, minute: number, source: SessionSource): GeneralThreadPage['threads'][number] => ({ id, title: id, status: 'idle', source, createdAt: at(minute), updatedAt: at(minute), originAgentId: null, originAgentName: null, automationName: null, outcome: null, firstMessage: null })

// More threads than a page: webhooks fill the list the screen holds, the older chats are on the hub only.
const BUSY = Array.from({ length: GENERAL_THREAD_PAGE + 1 }, (_, index) => conversation(`w${index}`, 30 + index, 'trigger'))

const renderFeed = (conversations: Conversation[], filter: ThreadFilter) => renderHook(({ filter }: { filter: ThreadFilter }) => useGeneralThreads(CALLER, 'a', conversations, filter), { initialProps: { filter } })

describe('the threads of one place', () => {
    beforeEach(() => fetchPage.mockReset())

    it('are filtered where they are when the list holds every thread', async () => {
        const { result } = await renderFeed([conversation('c1', 1, 'dashboard'), conversation('w1', 2, 'trigger')], { origin: 'webhook' })
        expect(result.current.threads.map(thread => thread.id)).toEqual(['w1'])
        expect(result.current.olderLeft).toBe(false)
        expect(result.current.settled).toBe(true)
        expect(fetchPage).not.toHaveBeenCalled()
    })

    it('are read from the hub when older threads are left there', async () => {
        fetchPage.mockResolvedValueOnce({ threads: [hubThread('c2', 2, 'dashboard'), hubThread('c1', 1, 'dashboard')], before: null })
        const { result } = await renderFeed(BUSY, { origin: 'chat' })
        await waitFor(() => expect(result.current.settled).toBe(true))
        expect(fetchPage).toHaveBeenCalledWith(CALLER, 'a', at(30), 'chat', undefined)
        expect(result.current.threads.map(thread => thread.id)).toEqual(['c2', 'c1'])
        expect(result.current.olderLeft).toBe(false)
    })

    it('go on from the cursor of the hub, and keep to the origin when a hub too old to filter sends them all', async () => {
        fetchPage.mockResolvedValueOnce({ threads: [hubThread('c3', 3, 'dashboard'), hubThread('w0', 30, 'trigger')], before: at(3) }).mockResolvedValueOnce({ threads: [hubThread('c1', 1, 'dashboard')], before: null })
        const { result } = await renderFeed(BUSY, { origin: 'chat' })
        await waitFor(() => expect(result.current.threads.map(thread => thread.id)).toEqual(['c3']))
        expect(result.current.olderLeft).toBe(true)

        await act(() => result.current.loadOlder())
        expect(fetchPage).toHaveBeenLastCalledWith(CALLER, 'a', at(3), 'chat', undefined)
        expect(result.current.threads.map(thread => thread.id)).toEqual(['c3', 'c1'])
        expect(result.current.olderLeft).toBe(false)
    })

    it('drop a page that comes back once another place is picked', async () => {
        let answerChats: (page: GeneralThreadPage) => void = () => {}
        fetchPage.mockImplementationOnce(() => new Promise(resolve => (answerChats = resolve))).mockResolvedValueOnce({ threads: [{ ...hubThread('r1', 1, 'schedule'), automationName: 'Weekly leads' }], before: null })
        const { result, rerender } = await renderFeed(BUSY, { origin: 'chat' })
        await rerender({ filter: { routine: { name: 'Weekly leads', byTitle: false } } })
        await act(async () => answerChats({ threads: [hubThread('c1', 2, 'dashboard')], before: null }))
        await waitFor(() => expect(result.current.threads.map(thread => thread.id)).toEqual(['r1']))
        expect(fetchPage).toHaveBeenLastCalledWith(CALLER, 'a', at(30), undefined, { name: 'Weekly leads', byTitle: false })
    })

    it('leave General as it was: its newest page, the older ones on demand, no origin asked', async () => {
        const { result } = await renderFeed(BUSY, {})
        expect(result.current.threads).toHaveLength(GENERAL_THREAD_PAGE)
        expect(result.current.olderLeft).toBe(true)
        expect(fetchPage).not.toHaveBeenCalled()
    })

    it('read the older runs of a routine from the oldest conversation the list holds, not through the ones it shows', async () => {
        const runs = Array.from({ length: GENERAL_THREAD_PAGE + 1 }, (_, index) => ({ ...conversation(`r${index}`, 30 + index, 'schedule'), automationName: 'Weekly leads' }))
        fetchPage.mockResolvedValueOnce({ threads: [{ ...hubThread('r-old', 2, 'schedule'), automationName: 'Weekly leads' }], before: null })
        const { result } = await renderFeed(runs, { routine: { name: 'Weekly leads', byTitle: false } })
        await waitFor(() => expect(result.current.settled).toBe(true))
        expect(fetchPage).toHaveBeenCalledWith(CALLER, 'a', at(30), undefined, { name: 'Weekly leads', byTitle: false })
        expect(result.current.threads.map(thread => thread.id)).toHaveLength(GENERAL_THREAD_PAGE + 2)
        expect(result.current.threads.at(-1)?.id).toBe('r-old')
    })
})
