import type { ThreadActivities } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { fetchThreadActivities } from '@/api/chat'

import type { ThreadItem } from './general-threads'
import { useThreadActivities } from './useThreadActivities'

jest.mock('@/api/chat', () => ({ fetchThreadActivities: jest.fn() }))
jest.mock('@/lib/use-app-active', () => ({ useAppActive: () => mockActive.value }))

const mockActive = { value: true }
const fetchActivities = jest.mocked(fetchThreadActivities)
const CALLER = { accessToken: 'token', workspaceId: 1 }

const thread = (status: ThreadItem['status']): ThreadItem => ({ id: 't1', title: 'Audit', status, source: 'dashboard', createdAt: '2026-12-31T08:00:00Z', updatedAt: '2026-12-31T08:00:00Z', automationName: null, outcome: null, originAgentName: null })
const doing = (doing: ThreadActivities['activities'][number]['doing']): ThreadActivities => ({ activities: [{ threadId: 't1', doing }] })

const show = (threads: ThreadItem[], onScreen = true) => renderHook((props: { threads: ThreadItem[]; onScreen: boolean }) => useThreadActivities(CALLER, 'a', props.threads, props.onScreen), { initialProps: { threads, onScreen } })
const tick = () => act(async () => void (await jest.advanceTimersByTimeAsync(4_000)))

describe('what the coworker is doing in its running threads', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        fetchActivities.mockReset().mockResolvedValue(doing({ phase: 'writing' }))
        mockActive.value = true
    })
    afterEach(() => jest.useRealTimers())

    it('asks nothing while no thread runs, off screen or in the background', async () => {
        await show([thread('idle')])
        await show([thread('working')], false)
        mockActive.value = false
        await show([thread('working')])
        await tick()
        expect(fetchActivities).not.toHaveBeenCalled()
    })

    it('follows a running thread', async () => {
        const { result, rerender } = await show([thread('working')])
        await act(async () => {})
        expect(result.current.get('t1')).toEqual({ act: 'writing', label: 'Writing' })
        await tick()
        expect(fetchActivities).toHaveBeenCalledTimes(2)

        fetchActivities.mockResolvedValue(doing({ phase: 'tool', tool: 'web_search' }))
        await tick()
        expect(result.current.get('t1')).toEqual({ act: 'searching', label: 'Searching the web' })

        await rerender({ threads: [thread('idle')], onScreen: true })
        expect(result.current.size).toBe(0)
    })

    it('holds what it knew through one failed read, then says nothing more', async () => {
        const { result } = await show([thread('working')])
        await act(async () => {})
        fetchActivities.mockRejectedValue(new Error('404'))
        await tick()
        expect(result.current.get('t1')).toEqual({ act: 'writing', label: 'Writing' })
        await tick()
        expect(result.current.size).toBe(0)
    })
})
