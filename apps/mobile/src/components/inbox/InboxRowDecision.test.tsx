import type { InboxItem } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'

import { ApiError } from '@/api/client'
import { InboxRowDecision } from './InboxRowDecision'

const mockFetchDecision = jest.fn()
const mockReply = jest.fn()
jest.mock('@/api/inbox', () => ({ fetchConversationDecision: (...args: unknown[]) => mockFetchDecision(...args) }))
jest.mock('@/api/chat', () => ({ replyToConversation: (...args: unknown[]) => mockReply(...args) }))
const mockCaller = { accessToken: 'token', workspaceId: 7 }
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
const mockDecisionHaptic = jest.fn()
jest.mock('@/lib/decision-haptics', () => ({ decisionHaptic: (approved: boolean) => mockDecisionHaptic(approved) }))
jest.mock('@/components/ui/GlassStatus', () => ({ GlassStatus: () => null }))

const item = (patch: Partial<InboxItem>): InboxItem => ({ id: 'row-1', sessionId: 'conv-1', sessionIds: ['conv-1'], agentId: 'a1', agentName: 'Scout', status: 'awaiting_approval', title: 'Invoices', message: 'Send 12 emails?', updatedAt: '2026-12-22T09:00:00Z', count: 1, ...patch })

describe('the answers of a « Needs you » row', () => {
    const onHold = jest.fn()

    beforeEach(() => {
        jest.useFakeTimers()
        onHold.mockReset()
        mockDecisionHaptic.mockReset()
        mockFetchDecision.mockReset()
        mockReply.mockReset().mockResolvedValue({ runId: 'run-1' })
    })

    afterEach(() => jest.useRealTimers())

    it('approves from the row, says so, then folds the row away', async () => {
        mockFetchDecision.mockResolvedValue({ toolCallId: 'call-1', form: 'decide', choices: [] })
        const onSettled = jest.fn()
        await render(<InboxRowDecision item={item({})} onHold={onHold} onSettled={onSettled} />)
        await fireEvent.press(await screen.findByText('Approve'))
        expect(mockReply).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, 'conv-1', { action: 'approve', toolCallId: 'call-1' })
        expect(onHold).toHaveBeenCalledWith(expect.objectContaining({ id: 'row-1' }), true)
        expect(await screen.findByText('Approved')).toBeTruthy()
        expect(mockDecisionHaptic.mock.calls).toEqual([[true]])
        expect(onSettled).not.toHaveBeenCalled()
        await act(async () => jest.advanceTimersByTime(1400))
        expect(onSettled).toHaveBeenCalledTimes(1)
    })

    it('sends the option picked as the answer of the question', async () => {
        mockFetchDecision.mockResolvedValue({ toolCallId: 'call-q', form: 'choose', choices: ['Pro', 'Team'] })
        await render(<InboxRowDecision item={item({ status: 'awaiting_question' })} onHold={onHold} onSettled={jest.fn()} />)
        await fireEvent.press(await screen.findByText('Team'))
        expect(mockReply).toHaveBeenCalledWith(expect.anything(), 'conv-1', { action: 'reply', toolCallId: 'call-q', text: 'Team' })
        expect(await screen.findByText('Sent: “Team”')).toBeTruthy()
    })

    it('shows the new request of a conversation that asks again, without folding it away', async () => {
        mockFetchDecision.mockResolvedValueOnce({ toolCallId: 'call-q', form: 'choose', choices: ['Blue', 'Green'] }).mockResolvedValueOnce({ toolCallId: 'call-f', form: 'choose', choices: ['Serif', 'Sans'] })
        const onSettled = jest.fn()
        const asked = item({ status: 'awaiting_question' })
        await render(<InboxRowDecision item={asked} onHold={onHold} onSettled={onSettled} />)
        await fireEvent.press(await screen.findByText('Blue'))
        expect(await screen.findByText('Sent: “Blue”')).toBeTruthy()
        await act(async () => jest.advanceTimersByTime(1400))
        expect(onSettled).toHaveBeenCalledTimes(1)

        await screen.rerender(<InboxRowDecision item={{ ...asked, updatedAt: '2026-12-22T09:05:00Z' }} onHold={onHold} onSettled={onSettled} />)
        expect(await screen.findByText('Serif')).toBeTruthy()
        expect(screen.queryByText('Sent: “Blue”')).toBeNull()
        await act(async () => jest.advanceTimersByTime(1400))
        expect(onSettled).toHaveBeenCalledTimes(1)
    })

    it('folds away at once a request answered elsewhere meanwhile', async () => {
        mockFetchDecision.mockResolvedValue({ toolCallId: 'call-1', form: 'decide', choices: [] })
        mockReply.mockRejectedValue(new ApiError(409, 'This request was already answered.', null))
        const onSettled = jest.fn()
        await render(<InboxRowDecision item={item({})} onHold={onHold} onSettled={onSettled} />)
        await fireEvent.press(await screen.findByText('Decline'))
        expect(onSettled).toHaveBeenCalledTimes(1)
        expect(mockDecisionHaptic.mock.calls).toEqual([[false]])
    })

    it('keeps its buttons and says so when the answer did not go', async () => {
        mockFetchDecision.mockResolvedValue({ toolCallId: 'call-1', form: 'decide', choices: [] })
        mockReply.mockRejectedValue(new Error('offline'))
        await render(<InboxRowDecision item={item({})} onHold={onHold} onSettled={jest.fn()} />)
        await fireEvent.press(await screen.findByText('Approve'))
        expect(await screen.findByText('Your answer did not go through. Try again.')).toBeTruthy()
        expect(screen.getByText('Approve')).toBeTruthy()
        expect(mockDecisionHaptic).not.toHaveBeenCalled()
        expect(onHold).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'row-1' }), false)
    })

    it('asks nothing of a row without a decision, nor of a grouped row', async () => {
        await render(<InboxRowDecision item={item({ status: 'error' })} onHold={onHold} onSettled={jest.fn()} />)
        await render(<InboxRowDecision item={item({ count: 2, sessionIds: ['conv-1', 'conv-2'] })} onHold={onHold} onSettled={jest.fn()} />)
        expect(mockFetchDecision).not.toHaveBeenCalled()
    })
})
