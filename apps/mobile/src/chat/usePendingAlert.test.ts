import type { SessionStatus } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import type { UIMessage } from 'ai'

import { acknowledgeAlert, runHeldMessage } from '@/api/chat'
import { usePendingAlert } from '@/chat/usePendingAlert'

jest.mock('@/api/chat', () => ({ acknowledgeAlert: jest.fn(async () => {}), runHeldMessage: jest.fn(async () => ({ runId: 'run-held' })) }))

const CALLER = { accessToken: 't', workspaceId: 7 }
const HELLO: UIMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }
const HELD: UIMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'alert-1', state: 'output-available', input: { kind: 'info', message: 'An email is waiting.', held: true }, output: 'Delivered.' } as never] }

async function waitingOn(messages: UIMessage[]) {
    const retry = jest.fn()
    const onStatusChange = jest.fn()
    const chat = { messages, sessionId: 's1', retry }
    const { result, rerender } = await renderHook(({ status }: { status: SessionStatus }) => usePendingAlert({ caller: CALLER, chat, status, settled: true, onStatusChange }), { initialProps: { status: 'awaiting_ack' } })
    return { result, rerender, retry, onStatusChange }
}

beforeEach(() => jest.clearAllMocks())

describe('the alert a conversation waits on', () => {
    // RER-1899
    it('stays pinned when the transcript no longer shows it, until it is marked as read', async () => {
        const { result, onStatusChange } = await waitingOn([HELLO])
        expect(result.current.readInPlace).toBe(false)
        const pinned = result.current.alert!
        expect(pinned).toMatchObject({ toolCallId: null, held: false })

        await act(() => result.current.acknowledge(pinned))
        expect(acknowledgeAlert).toHaveBeenCalledWith(CALLER, 's1')
        expect(onStatusChange).toHaveBeenCalledTimes(1)
        expect(result.current.alert).toBeNull()
    })

    it('is not read in place by a heads-up of an earlier turn', async () => {
        const earlier: UIMessage = { id: 'a0', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'alert-0', state: 'output-available', input: { kind: 'info', message: 'The digest is ready.' }, output: 'Delivered.' } as never] }
        const { result } = await waitingOn([earlier, HELLO])
        expect(result.current.readInPlace).toBe(false)
        expect(result.current.alert).toMatchObject({ toolCallId: null, held: false })
    })

    it('comes back for the next alert the transcript does not show', async () => {
        const { result, rerender } = await waitingOn([HELLO])
        await act(() => result.current.acknowledge(result.current.alert!))
        expect(result.current.alert).toBeNull()

        await rerender({ status: 'idle' })
        await rerender({ status: 'awaiting_ack' })
        expect(result.current.alert).toMatchObject({ toolCallId: null })
    })

    it('reads the conversation again when a teammate ran the held message first', async () => {
        jest.mocked(runHeldMessage).mockResolvedValueOnce({ runId: null })
        const { result, retry } = await waitingOn([HELLO, HELD])
        await act(() => result.current.runHeld(result.current.alert!))
        expect(retry).toHaveBeenCalledTimes(1)
        expect(result.current.alert).toBeNull()
    })
})
