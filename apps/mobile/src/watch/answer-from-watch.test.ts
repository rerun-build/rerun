import { ApiError } from '@/api/client'
import { backgroundCaller } from '@/notifications/background-caller'

import { answerFromWatch, replyOfWatch } from './answer-from-watch'
import type { WatchAnswerRequest } from './watch-link'

const mockReply = jest.fn()
jest.mock('@/api/chat', () => ({ replyToConversation: (...args: unknown[]) => mockReply(...args) }))
jest.mock('@/notifications/background-caller', () => ({ backgroundCaller: jest.fn() }))

const CALLER = { accessToken: 'jwt', workspaceId: 7 }
const signedIn = () => Promise.resolve(CALLER)
const request = (patch: Partial<WatchAnswerRequest>): WatchAnswerRequest => ({ kind: 'answer', id: 'r1', sessionId: 's1', action: 'approve', toolCallId: 'call-1', ...patch })

beforeEach(() => mockReply.mockReset().mockResolvedValue({ runId: 'run-1' }))

describe('replyOfWatch', () => {
    it('answers a tool call as the push buttons do, a free reply without one', () => {
        expect(replyOfWatch({ action: 'deny', toolCallId: 'call-1' })).toEqual({ action: 'deny', toolCallId: 'call-1' })
        expect(replyOfWatch({ action: 'reply', toolCallId: 'call-2', text: ' Ship faster ' })).toEqual({ action: 'reply', toolCallId: 'call-2', text: 'Ship faster' })
        expect(replyOfWatch({ action: 'reply', text: 'Go ahead' })).toEqual({ action: 'reply', text: 'Go ahead' })
        expect(replyOfWatch({ action: 'approve' })).toBeNull()
        expect(replyOfWatch({ action: 'reply', text: '  ' })).toBeNull()
    })
})

describe('answerFromWatch', () => {
    it('sends the answer to the conversation and words its receipt', async () => {
        await expect(answerFromWatch(request({}), signedIn)).resolves.toEqual({ kind: 'outcome', id: 'r1', sessionId: 's1', status: 'sent', receipt: 'Approved' })
        expect(mockReply).toHaveBeenCalledWith(CALLER, 's1', { action: 'approve', toolCallId: 'call-1' })
        await expect(answerFromWatch(request({ action: 'reply', text: 'Ship faster' }), signedIn)).resolves.toMatchObject({ status: 'sent', receipt: 'Sent: “Ship faster”' })
    })

    it('lets the request go when someone answered it first', async () => {
        mockReply.mockRejectedValue(new ApiError(409, 'Already answered'))
        await expect(answerFromWatch(request({}), signedIn)).resolves.toMatchObject({ status: 'answered', receipt: '' })
    })

    it('says it failed when the hub refuses, or nobody is signed in', async () => {
        mockReply.mockRejectedValue(new ApiError(500, 'Internal error'))
        const failed = { status: 'failed', receipt: 'Your answer did not go through. Try again.' }
        await expect(answerFromWatch(request({}), signedIn)).resolves.toMatchObject(failed)
        await expect(answerFromWatch(request({}), () => Promise.resolve(null))).resolves.toMatchObject(failed)
    })

    it('answers in the workspace of the push a notification’s button came from', async () => {
        jest.mocked(backgroundCaller).mockResolvedValue({ accessToken: 'jwt', workspaceId: 12 })
        await answerFromWatch(request({ workspaceId: 12 }))
        expect(backgroundCaller).toHaveBeenCalledWith(12)
        expect(mockReply).toHaveBeenCalledWith({ accessToken: 'jwt', workspaceId: 12 }, 's1', { action: 'approve', toolCallId: 'call-1' })
    })
})
