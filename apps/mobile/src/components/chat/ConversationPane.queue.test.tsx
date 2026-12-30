import type { QueuedMessage } from '@rerun/contracts'
import { act, fireEvent, screen } from '@testing-library/react-native'

import { chatIs, composerInput, describeOnIos, mockChat, mockQueue, openPane, type } from './conversation-pane.harness'

describeOnIos('the queue', () => {
    const waiting: QueuedMessage = { id: 'q1', text: 'Queued hello', createdAt: 0, behindRunId: 'run-1' }

    // RER-1768: on its way it leaves the strip but not the line; refused, it stays behind the run that refused it.
    it('sends what waits once the run is over, keeping it first in line until the hub names its run', async () => {
        mockQueue.queue = [waiting]
        await openPane()
        expect(mockChat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
        expect(mockQueue.leave).toHaveBeenCalledWith('q1')
        expect(screen.getByText('Queued hello')).toBeTruthy()
        mockQueue.leavingId = 'q1'
        await act(async () => mockChat.set({ ...mockChat.state }))
        expect(screen.queryByText('Queued hello')).toBeNull()
        await act(async () => mockChat.options!.onRefused!('Queued hello', 'run-2'))
        expect(mockQueue.enqueue).not.toHaveBeenCalled()
        expect(mockQueue.remove).not.toHaveBeenCalled()
        expect(mockQueue.rebind).toHaveBeenCalledWith('run-2')
        await act(async () => mockChat.options!.onRunStarted!('run-3'))
        expect(mockQueue.accepted).toHaveBeenCalledTimes(1)
    })

    it('leaves the queued message in line when the run that starts is a typed message', async () => {
        await openPane()
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await act(async () => mockChat.options!.onRunStarted!('run-4'))
        expect(mockQueue.accepted).not.toHaveBeenCalled()
    })

    it('opens a waiting message in the composer, and saves its new words where it stands', async () => {
        const sent = 'Queued hello\n\n[Attachments added to your workspace: chat-uploads/leads.csv]'
        mockQueue.queue = [{ ...waiting, text: sent }]
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        await type('A draft')
        mockQueue.startEdit.mockImplementationOnce((id: string) => void (mockQueue.editingId = id))
        mockQueue.saveEdit.mockImplementationOnce(() => void (mockQueue.editingId = null))
        await fireEvent.press(screen.getByLabelText('Edit queued message'))
        expect(mockQueue.startEdit).toHaveBeenCalledWith('q1')
        expect(composerInput().props.value).toBe('Queued hello')
        expect(screen.getByText('Editing message')).toBeTruthy()
        expect(screen.getByText('leads.csv')).toBeTruthy()
        expect(screen.queryByText('The replies after it are replaced.')).toBeNull()
        await type('Queued goodbye')
        await fireEvent.press(screen.getByLabelText('Send'))
        expect(mockQueue.saveEdit).toHaveBeenCalledWith('q1', 'Queued goodbye\n\n[Attachments added to your workspace: chat-uploads/leads.csv]')
        expect(mockQueue.enqueue).not.toHaveBeenCalled()
        expect(composerInput().props.value).toBe('A draft')
    })

    // RER-1947: iOS applies the correction waiting on the words being rewritten as they leave the field.
    it('gives the draft back when an edit is left with a correction waiting on it', async () => {
        mockQueue.queue = [{ ...waiting, text: 'Sorrel india' }]
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        await type('my draft')
        mockQueue.startEdit.mockImplementationOnce((id: string) => void (mockQueue.editingId = id))
        mockQueue.cancelEdit.mockImplementationOnce(() => void (mockQueue.editingId = null))
        await fireEvent.press(screen.getByLabelText('Edit queued message'))
        await type('Sorrel india changed')
        await fireEvent.press(screen.getByLabelText('Cancel the edit'))
        await type('Sorrel India changed')
        expect(composerInput().props.value).toBe('my draft')
    })

    it('holds what waits while a run is under way', async () => {
        mockQueue.queue = [waiting]
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('gives a queue found at opening back to the composer once its run is over', async () => {
        mockQueue.queue = [waiting]
        mockQueue.restoredIds = ['q1']
        await openPane()
        expect(mockChat.send).not.toHaveBeenCalled()
        expect(mockQueue.clear).toHaveBeenCalledTimes(1)
        expect(composerInput().props.value).toBe('Queued hello')
    })

    it('keeps a queue found at opening behind the run it waited on, and sends it from there', async () => {
        mockQueue.queue = [waiting]
        mockQueue.restoredIds = ['q1']
        mockChat.activeRunId.mockReturnValue('run-1')
        await openPane()
        expect(mockQueue.clear).not.toHaveBeenCalled()
        expect(mockChat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
    })
})
