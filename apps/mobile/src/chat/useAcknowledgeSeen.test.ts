import type { SessionStatus } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

import { acknowledgeAlert } from '@/api/chat'
import { useAcknowledgeSeen } from '@/chat/useAcknowledgeSeen'

jest.mock('@/api/chat', () => ({ acknowledgeAlert: jest.fn(async () => {}) }))

const acknowledge = jest.mocked(acknowledgeAlert)
const CALLER = { accessToken: 't', workspaceId: 7 }

let appStateListener: (state: AppStateStatus) => void = () => {}

function setAppState(state: AppStateStatus) {
    Object.defineProperty(AppState, 'currentState', { value: state, configurable: true })
}

type Props = { status: SessionStatus | null; shown: boolean; focused: boolean; sessionId: string | null }

async function seen(initial: Partial<Props> = {}) {
    const onAcknowledged = jest.fn()
    const { rerender } = await renderHook((props: Props) => useAcknowledgeSeen({ caller: CALLER, onAcknowledged, ...props }), { initialProps: { status: 'error', shown: true, focused: true, sessionId: 's1', ...initial } })
    return { rerender, onAcknowledged }
}

beforeEach(() => {
    acknowledge.mockClear()
    setAppState('active')
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
        appStateListener = listener as (state: AppStateStatus) => void
        return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
    })
})

afterEach(() => {
    jest.restoreAllMocks()
})

describe('a conversation that stopped on an error', () => {
    it('is acknowledged once it is on screen, then the list reads it again', async () => {
        const { onAcknowledged, rerender } = await seen()
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(1)
        expect(acknowledge).toHaveBeenCalledWith(CALLER, 's1')
        expect(onAcknowledged).toHaveBeenCalledTimes(1)

        await rerender({ status: 'error', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(1)
    })

    it('waits while a thread or a sheet covers it, and is acknowledged once it is back on top', async () => {
        const { rerender } = await seen({ focused: false })
        await act(async () => {})
        expect(acknowledge).not.toHaveBeenCalled()

        await rerender({ status: 'error', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(1)
    })

    it('waits while the app is in the background, and is acknowledged once it comes back', async () => {
        setAppState('background')
        await seen()
        await act(async () => {})
        expect(acknowledge).not.toHaveBeenCalled()

        await act(async () => appStateListener('active'))
        expect(acknowledge).toHaveBeenCalledTimes(1)
    })

    it('waits for the transcript, and leaves alone a conversation that waits on an answer', async () => {
        const { rerender } = await seen({ shown: false })
        await act(async () => {})
        await rerender({ status: 'awaiting_question', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).not.toHaveBeenCalled()
    })

    it('is acknowledged again when it fails anew', async () => {
        const { rerender } = await seen()
        await act(async () => {})
        await rerender({ status: 'working', shown: false, focused: true, sessionId: 's1' })
        await rerender({ status: 'error', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(2)
    })
})

// RER-1899
describe('a conversation that left a heads-up', () => {
    it('is acknowledged once it is on screen', async () => {
        const { onAcknowledged, rerender } = await seen({ status: 'awaiting_ack' })
        await act(async () => {})
        await rerender({ status: 'awaiting_ack', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(1)
        expect(onAcknowledged).toHaveBeenCalledTimes(1)
    })

    it('waits while it is not shown, covered, or the app is in the background', async () => {
        setAppState('background')
        const { rerender } = await seen({ status: 'awaiting_ack' })
        await rerender({ status: 'awaiting_ack', shown: true, focused: false, sessionId: 's1' })
        await rerender({ status: 'awaiting_ack', shown: false, focused: true, sessionId: 's1' })
        await act(async () => appStateListener('active'))
        expect(acknowledge).not.toHaveBeenCalled()
    })

    it('is acknowledged when the conversation then stops on an error', async () => {
        const { rerender } = await seen({ status: 'awaiting_ack' })
        await act(async () => {})
        await rerender({ status: 'error', shown: true, focused: true, sessionId: 's1' })
        await act(async () => {})
        expect(acknowledge).toHaveBeenCalledTimes(2)
    })
})
