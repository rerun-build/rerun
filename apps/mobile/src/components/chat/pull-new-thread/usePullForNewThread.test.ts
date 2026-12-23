import { act, renderHook } from '@testing-library/react-native'
import { Platform } from 'react-native'

import { threadHref } from '@/components/chat/threads/thread-navigation'

import { PULL_TO_OPEN, usePullForNewThread } from './usePullForNewThread'

const mockRouter = { push: jest.fn(), replace: jest.fn() }
jest.mock('expo-router', () => ({
    router: { push: (...args: unknown[]) => mockRouter.push(...args), replace: (...args: unknown[]) => mockRouter.replace(...args) },
    useNavigation: () => ({ getState: () => undefined }),
}))
const mockImpact = jest.fn()
jest.mock('@/lib/haptics', () => ({ impactAsync: (...args: unknown[]) => mockImpact(...args), selectionAsync: jest.fn(), ImpactFeedbackStyle: { Medium: 'medium' } }))

const pull = (options: Partial<Parameters<typeof usePullForNewThread>[0]> = {}) => renderHook(() => usePullForNewThread({ enabled: true, agentId: 'pulse', overGeneral: false, ...options }))

type Scroll = ReturnType<typeof usePullForNewThread>['scroll']

async function drag(scroll: Scroll, { from, to }: { from: number; to: number }) {
    await act(async () => {
        scroll.onScroll(from)
        scroll.onDragStart(from)
        scroll.onScroll(to)
        scroll.onDragEnd()
    })
}

// iOS reads its own bounce from the scroll events; Android pulls through a pan of its own instead.
const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

describeOnIos('usePullForNewThread', () => {
    beforeEach(() => jest.clearAllMocks())

    it('opens a new conversation in place of the thread once pulled all the way, with one haptic', async () => {
        const { result } = await pull()
        await drag(result.current.scroll, { from: 0, to: PULL_TO_OPEN + 10 })
        expect(mockImpact).toHaveBeenCalledTimes(1)
        expect(mockRouter.replace).toHaveBeenCalledWith(threadHref('pulse', 'new'))
        expect(mockRouter.push).not.toHaveBeenCalled()
    })

    it('pushes the new conversation over General', async () => {
        const { result } = await pull({ overGeneral: true })
        await drag(result.current.scroll, { from: 0, to: PULL_TO_OPEN })
        expect(mockRouter.push).toHaveBeenCalledWith(threadHref('pulse', 'new'))
        expect(mockRouter.replace).not.toHaveBeenCalled()
    })

    it('does nothing when let go before the cue is full', async () => {
        const { result } = await pull()
        await drag(result.current.scroll, { from: 0, to: PULL_TO_OPEN - 20 })
        expect(mockImpact).not.toHaveBeenCalled()
        expect(mockRouter.replace).not.toHaveBeenCalled()
    })

    it('leaves the cue empty while the thread bounces back after a let go', async () => {
        const { result } = await pull()
        await drag(result.current.scroll, { from: 0, to: PULL_TO_OPEN - 20 })
        await act(async () => result.current.scroll.onScroll(40))
        expect(result.current.progress.get()).toBe(0)
    })

    it('ignores a fling that lands on the end without a finger', async () => {
        const { result } = await pull()
        await act(async () => {
            result.current.scroll.onScroll(-400)
            result.current.scroll.onScroll(PULL_TO_OPEN + 40)
            result.current.scroll.onDragEnd()
        })
        expect(mockImpact).not.toHaveBeenCalled()
        expect(mockRouter.replace).not.toHaveBeenCalled()
    })

    it('ignores a drag that started far from the end', async () => {
        const { result } = await pull()
        await drag(result.current.scroll, { from: -400, to: PULL_TO_OPEN + 40 })
        expect(mockRouter.replace).not.toHaveBeenCalled()
    })

    it('does nothing while turned off', async () => {
        const { result } = await pull({ enabled: false })
        await drag(result.current.scroll, { from: 0, to: PULL_TO_OPEN + 40 })
        expect(mockImpact).not.toHaveBeenCalled()
        expect(mockRouter.replace).not.toHaveBeenCalled()
    })
})
