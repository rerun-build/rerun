import { act, renderHook } from '@testing-library/react-native'

import { fetchTeamActivities } from '@/api/board'

import type { HomeCoworker } from './board'
import { useCoworkerActivities } from './useCoworkerActivities'

jest.mock('@/api/board', () => ({ fetchTeamActivities: jest.fn() }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 1 } } }) }))
jest.mock('@/lib/use-app-active', () => ({ useAppActive: () => true }))
jest.mock('expo-router', () => {
    const { useEffect } = jest.requireActual('react')
    return {
        useFocusEffect: (effect: () => void | (() => void)) =>
            useEffect(() => {
                const leave = effect()
                mockScreen.leave = () => leave?.()
            }, [effect]),
    }
})

const mockScreen = { leave: () => {} }
const fetchActivities = jest.mocked(fetchTeamActivities)

const coworker = (id: string, status: HomeCoworker['status'], paused = false) => ({ id, name: id, status, paused }) as HomeCoworker
const show = (listed: HomeCoworker[]) => renderHook((props: { listed: HomeCoworker[] }) => useCoworkerActivities(props.listed), { initialProps: { listed } })
const tick = () => act(async () => void (await jest.advanceTimersByTimeAsync(4_000)))

describe('what the coworkers of the Home are doing', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        fetchActivities.mockReset().mockResolvedValue({
            activities: [
                { agentId: 'scout', doing: { phase: 'writing' } },
                { agentId: 'ledger', doing: { phase: 'tool', tool: 'web_search' } },
            ],
        })
    })
    afterEach(() => jest.useRealTimers())

    it('asks nothing while no coworker with a row works', async () => {
        await show([])
        await show([coworker('scout', 'idle'), coworker('ledger', 'working', true)])
        await tick()
        expect(fetchActivities).not.toHaveBeenCalled()
    })

    it('reads every coworker at once, and keeps its pace when the list is drawn again', async () => {
        const { result, rerender } = await show([coworker('scout', 'working'), coworker('ledger', 'working')])
        await act(async () => {})
        expect(fetchActivities).toHaveBeenCalledTimes(1)
        expect(result.current.get('scout')).toEqual({ act: 'writing', label: 'Writing' })
        expect(result.current.get('ledger')).toEqual({ act: 'searching', label: 'Searching the web' })

        await rerender({ listed: [coworker('scout', 'working'), coworker('ledger', 'working')] })
        expect(fetchActivities).toHaveBeenCalledTimes(1)
        await tick()
        expect(fetchActivities).toHaveBeenCalledTimes(2)
    })

    it('stops while another screen covers the list', async () => {
        const { result } = await show([coworker('scout', 'working')])
        await act(async () => {})
        await act(async () => mockScreen.leave())
        await tick()
        expect(fetchActivities).toHaveBeenCalledTimes(1)
        expect(result.current.size).toBe(0)
    })

    it('never asks twice at once, and forgets what it knew while an answer is late', async () => {
        const { result } = await show([coworker('scout', 'working')])
        await act(async () => {})
        let answer = (_: Awaited<ReturnType<typeof fetchTeamActivities>>) => {}
        fetchActivities.mockImplementation(() => new Promise(resolve => (answer = resolve)))
        await tick()
        await tick()
        await tick()
        expect(fetchActivities).toHaveBeenCalledTimes(2)
        expect(result.current.size).toBe(0)

        await act(async () => answer({ activities: [{ agentId: 'scout', doing: { phase: 'thinking' } }] }))
        expect(result.current.get('scout')).toEqual({ act: 'thinking', label: 'Thinking' })
        await tick()
        expect(fetchActivities).toHaveBeenCalledTimes(3)
    })
})
