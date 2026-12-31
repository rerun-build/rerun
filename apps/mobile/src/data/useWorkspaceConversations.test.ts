import type { Conversation, WorkspaceConversations } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { ApiError } from '@/api/client'
import { clearLocalCache } from '@/data/local-cache'
import { BURST_MS } from '@/data/useLiveReload'
import { realtime } from '@/test/realtime'

import { useWorkspaceConversations } from './useWorkspaceConversations'

const mockFetch = jest.fn<Promise<WorkspaceConversations>, [unknown, number]>()

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
const mockPin = jest.fn<Promise<void>, [unknown, unknown]>()
jest.mock('@/api/conversations-list', () => ({ setConversationPin: (caller: unknown, input: unknown) => mockPin(caller, input), fetchWorkspaceConversations: (caller: unknown, limit: number) => mockFetch(caller, limit) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))
jest.mock('@/auth/supabase', () => ({ supabase: require('@/test/realtime').fakeSupabase }))

const AGENTS = ['scout', 'writer']
const conversation = (id: string): Conversation => ({ id, agentId: 'scout', engineSessionId: id, title: id, status: 'idle', source: 'dashboard', updatedAt: '2026-11-19T08:00:00.000Z', originAgentName: null })
const answer = (ids: string[], before: string | null = null): WorkspaceConversations => ({ conversations: ids.map(conversation), before })

async function mount(enabled = true) {
    const hook = await renderHook(() => useWorkspaceConversations(enabled, AGENTS))
    await act(async () => {})
    return hook
}

const later = () =>
    act(async () => {
        jest.advanceTimersByTime(BURST_MS)
    })

describe('useWorkspaceConversations', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        clearLocalCache()
        mockFetch.mockReset()
        realtime.reset()
    })
    afterEach(() => jest.useRealTimers())

    it('asks and hears nothing while the Home lists coworkers', async () => {
        const { result } = await mount(false)
        expect(result.current.state).toBe('off')
        expect(mockFetch).not.toHaveBeenCalled()
        expect(realtime.live()).toHaveLength(0)
    })

    it('hears the coworkers of the Home and the caller’s own threads with the Chief of Staff', async () => {
        mockFetch.mockResolvedValue(answer(['a']))
        await mount()
        const filters = realtime.live().flatMap(channel => channel.bindings.filter(binding => binding.table === 'sessions').map(binding => binding.filter))
        expect(filters).toEqual(expect.arrayContaining(['agent_id=in.(scout,writer)', 'owner_user_id=eq.u1']))
    })

    it('reads again when a conversation moves or one it shows is deleted, not for one of another workspace', async () => {
        mockFetch.mockResolvedValue(answer(['a']))
        await mount()
        realtime.deleted('sessions', 'elsewhere')
        await later()
        expect(mockFetch).toHaveBeenCalledTimes(1)
        realtime.deleted('sessions', 'a')
        await later()
        expect(mockFetch).toHaveBeenCalledTimes(2)
        realtime.change('sessions')
        await later()
        expect(mockFetch).toHaveBeenCalledTimes(3)
    })

    it('keeps its rows while it reads the older ones, then stops at the end', async () => {
        mockFetch.mockResolvedValueOnce(answer(['a'], '2026-11-19T08:00:00.000Z'))
        const { result } = await mount()
        let settle!: (value: WorkspaceConversations) => void
        mockFetch.mockReturnValueOnce(new Promise(resolve => (settle = resolve)))
        await act(async () => result.current.loadOlder())
        expect(result.current).toMatchObject({ state: 'ready', loadingOlder: true, conversations: [{ id: 'a' }] })
        expect(mockFetch.mock.calls.map(([, limit]) => limit)).toEqual([50, 100])
        await act(async () => settle(answer(['a', 'b'])))
        expect(result.current).toMatchObject({ state: 'ready', loadingOlder: false, conversations: [{ id: 'a' }, { id: 'b' }] })
        await act(async () => result.current.loadOlder())
        expect(mockFetch).toHaveBeenCalledTimes(2)
    })

    it('leaves the Home as far back as it was read when the car reads its own list, and the other way round', async () => {
        mockFetch.mockImplementation(async (_caller, limit) => answer(limit > 50 ? ['a', 'b'] : ['a'], '2026-11-19T08:00:00.000Z'))
        const { result: home } = await mount()
        await act(async () => home.current.loadOlder())
        const { result: car } = await renderHook(() => useWorkspaceConversations(true, AGENTS, 'car'))
        await act(async () => car.current.reload())
        expect(home.current).toMatchObject({ loadingOlder: false, conversations: [{ id: 'a' }, { id: 'b' }] })
        expect(car.current).toMatchObject({ loadingOlder: false, conversations: [{ id: 'a' }] })

        await act(async () => car.current.loadOlder())
        await act(async () => home.current.reload())
        expect(mockFetch.mock.calls.map(([, limit]) => limit)).toEqual([50, 100, 50, 50, 100, 100])
        expect(car.current).toMatchObject({ loadingOlder: false, conversations: [{ id: 'a' }, { id: 'b' }] })
    })

    it('says a first read failed, and lists on a retry', async () => {
        mockFetch.mockRejectedValueOnce(new Error('offline'))
        const { result } = await mount()
        expect(result.current.state).toBe('error')
        mockFetch.mockResolvedValueOnce(answer(['a']))
        await act(async () => result.current.reload())
        expect(result.current.state).toBe('ready')
    })

    it('tells a hub older than the list from one that failed', async () => {
        mockFetch.mockRejectedValue(new ApiError(404, 'Not found'))
        expect((await mount()).result.current.state).toBe('unserved')
    })

    it('pins at once, and puts the pins back when the hub refuses', async () => {
        mockFetch.mockResolvedValue({ ...answer(['a', 'b']), pins: ['b'] })
        const { result } = await mount()
        let refuse!: (error: Error) => void
        mockPin.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
        let pinning!: Promise<void>
        await act(async () => void (pinning = result.current.setPinned('a', true)))
        expect(result.current).toMatchObject({ pins: ['b', 'a'] })
        const refused = expect(pinning).rejects.toThrow('full')
        await act(async () => refuse(new Error('full')))
        await refused
        expect(result.current).toMatchObject({ pins: ['b'] })
        expect(mockPin).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, { pin: 'a', pinned: true })
    })

    it('has no pins on a hub older than them', async () => {
        mockFetch.mockResolvedValue(answer(['a']))
        const { result } = await mount()
        expect(result.current).toMatchObject({ state: 'ready', pins: null })
    })
})
