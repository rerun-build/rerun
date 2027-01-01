import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import type { UIMessage } from 'ai'
import { Alert } from 'react-native'

import { asking, callingUnknown, chatIs, composerInput, conversation, describeOnIos, FOREMAN, mockChat, mockQueue, mockReturnKey, mockSkillProposalsFor, mockTakeover, mockUploadChatFile, openPane, PULSE, said, type, withAppInForeground } from './conversation-pane.harness'

import { ApiError } from '@/api/client'
import { hangUpCall, placeCall } from '@/call/active-call'
import type { VoiceSender } from '@/components/chat/useVoiceMessage'
import { dropKeptRecordings } from '@/data/voice-drafts'

// What one conversation on screen shows and does, whatever page holds it: its loading, failed and
// empty states, the block that waits on an answer, and what a send does while a run holds the
// conversation. The queue it leaves behind: ConversationPane.queue.test.tsx.

describeOnIos('what a conversation shows', () => {
    it('shows a skeleton while its history loads', async () => {
        chatIs({ history: 'loading', messages: [] })
        await openPane()
        expect(screen.getByLabelText('Loading the conversation')).toBeTruthy()
    })

    it('says its history could not be loaded, and reads it again on Retry', async () => {
        chatIs({ history: 'error', messages: [] })
        await openPane()
        expect(screen.getByText('We could not load this conversation.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Retry'))
        expect(mockChat.retry).toHaveBeenCalledTimes(1)
    })

    it('shows the coworker’s empty state on a conversation with no message', async () => {
        chatIs({ messages: [] })
        await openPane()
        expect(screen.getByTestId('coworker-empty').props.children).toBe('awake')
        expect(composerInput()).toBeTruthy()
    })

    it('shows an offline coworker asleep', async () => {
        chatIs({ messages: [] })
        await openPane({ coworker: { ...PULSE, status: 'offline' } })
        expect(screen.getByTestId('coworker-empty').props.children).toBe('asleep')
    })

    it('shows the Chief of Staff’s own empty state', async () => {
        chatIs({ messages: [] })
        await openPane({ coworker: FOREMAN })
        expect(screen.getByTestId('foreman-empty')).toBeTruthy()
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('reads the skill proposals of a Chief of Staff conversation, as a coworker’s', async () => {
        await openPane({ coworker: FOREMAN })
        expect(mockSkillProposalsFor).toHaveBeenLastCalledWith('s1')
    })

    it('shows General’s threads instead of the empty state when it has no message yet', async () => {
        chatIs({ messages: [] })
        await openPane({ threads: [{ id: 't1', title: 'Webhook run', status: 'idle', source: 'trigger', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z', firstMessage: null }] })
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('shows the transcript', async () => {
        await openPane()
        expect(screen.getByText('Hello Ada')).toBeTruthy()
        expect(screen.queryByTestId('coworker-empty')).toBeNull()
    })

    it('shows the run’s status while it works', async () => {
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        expect(screen.getByTestId('run-status')).toBeTruthy()
    })

    it('reads the conversation again once a call the car held in it is over, and only then', async () => {
        await openPane()
        await act(async () => void placeCall('car', { agentId: 'a1', name: 'Pulse', sessionId: 'another' }))
        await act(async () => hangUpCall())
        await act(async () => void placeCall('car', { agentId: 'a1', name: 'Pulse', sessionId: 's1' }))
        expect(mockChat.reread).not.toHaveBeenCalled()
        await act(async () => hangUpCall())
        expect(mockChat.reread).toHaveBeenCalledTimes(1)
    })

    describe('the pull for a new conversation', () => {
        const hint = () => screen.queryByTestId('new-thread-pull')

        it('waits under the last message, without a word until the thread is pulled', async () => {
            await openPane()
            expect(hint()).toBeTruthy()
            expect(screen.queryByText('Swipe up for a new conversation')).toBeNull()
        })

        it('says nothing on a new empty conversation', async () => {
            chatIs({ messages: [], sessionId: null })
            await openPane()
            expect(hint()).toBeNull()
        })

        it('says nothing while a run works', async () => {
            chatIs({ busy: true, status: 'streaming' })
            await openPane({ status: 'working' })
            expect(hint()).toBeNull()
        })

        it('says nothing while a card waits on an answer', async () => {
            chatIs({ messages: [...conversation, asking] })
            await openPane({ status: 'awaiting_question' })
            expect(hint()).toBeNull()
        })
    })

    it('shows the error the run ended on, and asks again from it', async () => {
        chatIs({ error: new Error('The provider is overloaded') })
        await openPane({ status: 'error' })
        expect(screen.getByText('The provider is overloaded')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('error-card'))
        expect(mockChat.retryError).toHaveBeenCalledTimes(1)
    })

    describe('a conversation that stopped on an error before it was opened', () => {
        withAppInForeground()

        it('shows why it stopped, then sets it back to rest and reads the list again', async () => {
            const { acknowledgeAlert } = jest.requireMock<{ acknowledgeAlert: jest.Mock }>('@/api/chat')
            const onStatusChange = jest.fn()
            chatIs({ replayedError: 'Hit 5-hour usage limit' })
            await openPane({ status: 'error', onStatusChange })
            expect(screen.getByText('Hit 5-hour usage limit')).toBeTruthy()
            expect(acknowledgeAlert).toHaveBeenCalledTimes(1)
            expect(acknowledgeAlert).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: expect.any(Number) }), 's1')
            expect(onStatusChange).toHaveBeenCalledTimes(1)
        })

        it('stays in error while nothing on screen says why', async () => {
            const { acknowledgeAlert } = jest.requireMock<{ acknowledgeAlert: jest.Mock }>('@/api/chat')
            await openPane({ status: 'error' })
            expect(screen.queryByTestId('error-card')).toBeNull()
            expect(acknowledgeAlert).not.toHaveBeenCalled()
        })
    })
})

describeOnIos('an alert that waits to be read', () => {
    withAppInForeground()
    const chatApi = () => jest.requireMock<{ acknowledgeAlert: jest.Mock; runHeldMessage: jest.Mock }>('@/api/chat')
    const alerting = (input: { message: string; held?: true }) => [said('u1', 'user', 'Subject: Invitation'), { id: 'a1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'alert-1', state: 'output-available', input: { kind: 'info', ...input }, output: 'Delivered.' } as never] } satisfies UIMessage]
    const HELD = 'An email from someone outside the workspace is waiting.'

    describe.each([PULSE, FOREMAN])('on a message held before it ran, with $name', coworker => {
        beforeEach(() => chatIs({ messages: alerting({ message: HELD, held: true }) }))

        it('runs it anyway, then reads the conversation again to follow the run', async () => {
            const onStatusChange = jest.fn()
            await openPane({ coworker, status: 'awaiting_ack', onStatusChange })
            expect(screen.getByText('Message held')).toBeTruthy()
            expect(screen.getByText(HELD)).toBeTruthy()
            await fireEvent.press(screen.getByText('Run anyway'))
            expect(chatApi().runHeldMessage).toHaveBeenCalledTimes(1)
            expect(chatApi().runHeldMessage).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 7 }), 's1')
            expect(chatApi().acknowledgeAlert).not.toHaveBeenCalled()
            expect(mockChat.retry).toHaveBeenCalledTimes(1)
            expect(onStatusChange).toHaveBeenCalledTimes(1)
            await waitFor(() => expect(screen.queryByText('Run anyway')).toBeNull())
        })

        it('files it without running it', async () => {
            await openPane({ coworker, status: 'awaiting_ack' })
            await fireEvent.press(screen.getByText('Mark as read'))
            expect(chatApi().acknowledgeAlert).toHaveBeenCalledTimes(1)
            expect(chatApi().runHeldMessage).not.toHaveBeenCalled()
        })
    })

    it.each([
        { error: new ApiError(409, 'The coworker is still working. Try again in a moment.', null, 'coworkerStillWorking'), shown: 'The coworker is still working. Try again in a moment.' },
        { error: new TypeError('Network request failed'), shown: 'Could not run this message. Try again in a moment.' },
    ])('says why it did not run and keeps both choices: $shown', async ({ error, shown }) => {
        chatApi().runHeldMessage.mockRejectedValueOnce(error)
        chatIs({ messages: alerting({ message: HELD, held: true }) })
        await openPane({ status: 'awaiting_ack' })
        await fireEvent.press(screen.getByText('Run anyway'))
        expect(screen.getByText(shown)).toBeTruthy()
        expect(mockChat.retry).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByText('Run anyway'))
        expect(chatApi().runHeldMessage).toHaveBeenCalledTimes(2)
    })

    it.each([PULSE, FOREMAN])('reads a heads-up by showing it in the thread, with $name', async coworker => {
        const onStatusChange = jest.fn()
        chatIs({ messages: alerting({ message: 'The digest is ready.' }) })
        await openPane({ coworker, status: 'awaiting_ack', onStatusChange })
        expect(screen.queryByText('Mark as read')).toBeNull()
        expect(screen.queryByText('Run anyway')).toBeNull()
        expect(chatApi().acknowledgeAlert).toHaveBeenCalledTimes(1)
        expect(onStatusChange).toHaveBeenCalledTimes(1)
    })
})

describeOnIos('a block that waits on an answer', () => {
    it('takes the composer’s place while the session waits on the person', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        expect(screen.getByTestId('hitl-block')).toBeTruthy()
        expect(screen.getByText('question')).toBeTruthy()
        expect(screen.queryByTestId('composer-input')).toBeNull()
    })

    it('sends its answer as a message', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        await fireEvent.press(screen.getByTestId('hitl-answer'))
        // It names its card: the hub refuses it once answered elsewhere (RER-1510).
        expect(mockChat.send).toHaveBeenCalledWith('Yes, the Pro plan', undefined, { answering: 'call-1' })
    })

    // RER-1775: its takeover.ended webhook carries the card's request_id.
    it('answers a takeover naming its card', async () => {
        const takingOver: UIMessage = { id: 'a4', role: 'assistant', parts: [{ type: 'tool-request_takeover', toolCallId: 'call-3', state: 'input-available', input: { url: 'https://shop.test/login', reason: 'Sign in' } } as never] }
        chatIs({ messages: [...conversation, takingOver] })
        await openPane({ status: 'awaiting_approval' })
        await act(async () => mockTakeover.answer?.('Handed back'))
        expect(mockChat.send).toHaveBeenCalledWith('Handed back', undefined, { answering: 'call-3' })
    })

    it('closes and stops the run when dismissed', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        await fireEvent.press(screen.getByTestId('hitl-dismiss'))
        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('hitl-block')).toBeNull()
    })

    it('stays closed on a session the hub says is idle', async () => {
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'idle' })
        expect(screen.queryByTestId('hitl-block')).toBeNull()
        expect(composerInput()).toBeTruthy()
    })

    it('waits for the hub’s own copy of a transcript kept from the last visit', async () => {
        chatIs({ messages: [...conversation, asking], fresh: false })
        await openPane({ status: 'awaiting_question' })
        expect(screen.queryByTestId('hitl-block')).toBeNull()
    })

    it('names a call the app cannot draw, answered in the composer', async () => {
        chatIs({ messages: [...conversation, callingUnknown] })
        await openPane({ status: 'waiting_human' })
        expect(screen.getByTestId('unknown-call').props.children).toBe('future_tool')
        expect(composerInput()).toBeTruthy()
    })
})

describeOnIos('sending', () => {
    it('sends what was typed and empties the composer', async () => {
        await openPane()
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        expect(mockChat.send).toHaveBeenCalledWith('Hello', undefined)
        expect(composerInput().props.value).toBe('')
    })

    it('keeps the draft when the conversation is left and opened again', async () => {
        await openPane({ coworker: FOREMAN })
        await type('Half a question for the Chief of Staff')
        await screen.unmount()
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('Half a question for the Chief of Staff')
    })

    it('keeps each conversation’s own draft', async () => {
        await openPane({ coworker: FOREMAN })
        await type('For the Chief of Staff')
        await screen.unmount()
        await openPane({ coworker: PULSE })
        expect(composerInput().props.value).toBe('')
    })

    it('forgets the draft once it is sent', async () => {
        await openPane({ coworker: FOREMAN })
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await screen.unmount()
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('')
    })

    it('takes along what is typed while a new conversation is being born, and leaves the next one empty', async () => {
        chatIs({ messages: [], sessionId: null })
        await openPane({ coworker: FOREMAN })
        await type('Hello')
        await fireEvent.press(screen.getByLabelText('Send'))
        await type('And one more thing')
        await act(async () => mockChat.set({ ...mockChat.state, sessionId: 's9' }))
        await screen.unmount()

        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('')
        await screen.unmount()

        chatIs({ sessionId: 's9' })
        await openPane({ coworker: FOREMAN })
        expect(composerInput().props.value).toBe('And one more thing')
    })

    it('sends what the search asked once the history is in, and only once', async () => {
        chatIs({ messages: [] })
        await openPane({ initialMessage: 'Find my invoices' })
        await act(async () => mockChat.set({ ...mockChat.state, messages: [said('u9', 'user', 'Find my invoices')] }))
        expect(mockChat.send).toHaveBeenCalledTimes(1)
        expect(mockChat.send).toHaveBeenCalledWith('Find my invoices', undefined)
    })

    it('sends the files once when sent again while they upload', async () => {
        let arrive = (_path: string) => {}
        mockUploadChatFile.mockImplementation(() => new Promise<string>(resolve => (arrive = resolve)))
        await openPane()
        await fireEvent.press(screen.getByLabelText('Attach'))
        await fireEvent.press(screen.getByLabelText('Files'))
        await waitFor(() => expect(screen.getByText('brief.pdf')).toBeTruthy())
        await type('Here is the brief')
        await fireEvent(composerInput(), 'focus')
        await act(async () => {
            mockReturnKey.press()
            mockReturnKey.press()
            mockReturnKey.press()
        })
        expect(screen.getByLabelText('Send')).toBeBusy()
        expect(mockUploadChatFile).toHaveBeenCalledTimes(1)
        await act(async () => arrive('chat-uploads/brief.pdf'))
        await waitFor(() => expect(mockChat.send).toHaveBeenCalledTimes(1))
    })

    it('queues what is sent while a run holds the conversation, behind that run', async () => {
        chatIs({ busy: true, status: 'streaming' })
        mockChat.activeRunId.mockReturnValue('run-7')
        await openPane({ status: 'working' })
        await type('Later')
        await fireEvent.press(screen.getByLabelText('Send'))
        expect(mockQueue.enqueue).toHaveBeenCalledWith('Later', 'run-7')
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('queues a message the engine refused behind the run that held the conversation', async () => {
        await openPane()
        await act(async () => mockChat.options!.onRefused!('Hi again', 'run-1'))
        expect(mockQueue.enqueue).toHaveBeenCalledWith('Hi again', 'run-1')
    })

    it('stops the run, and says so when the hub could not', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        mockChat.stop.mockResolvedValue(false)
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ status: 'working' })
        await fireEvent.press(screen.getByLabelText('Stop'))
        await act(async () => {})
        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(alert).toHaveBeenCalledWith('Could not stop this run', expect.any(String))
        alert.mockRestore()
    })
})

describeOnIos('a question on the side', () => {
    const voiceOf = () => jest.requireMock<{ mockComposerProps: { current: { voice?: VoiceSender } | null } }>('@/components/chat/Composer').mockComposerProps.current?.voice

    it('asks a spoken question on the side, without keeping its audio nor sending it to the conversation', async () => {
        const { askSideQuestion } = jest.requireMock<{ askSideQuestion: jest.Mock }>('@/api/side-question')
        const { uploadVoiceRecording } = jest.requireMock<{ uploadVoiceRecording: jest.Mock }>('@/api/uploads')
        await openPane({ status: 'working' })
        await type('/btw ')
        expect(screen.getByText('Ask without stopping Pulse')).toBeTruthy()

        const voice = voiceOf()
        if (!voice || 'keep' in voice) throw new Error('A question on the side is a dictation')
        await act(async () => voice.send('How far along are you?'))

        expect(askSideQuestion).toHaveBeenCalledWith(expect.anything(), { kind: 'coworker', agentId: 'agent-1' }, 's1', 'How far along are you?', expect.anything())
        expect(uploadVoiceRecording).not.toHaveBeenCalled()
        expect(mockChat.send).not.toHaveBeenCalled()
    })

    it('keeps the audio of a voice message outside of it', async () => {
        await openPane()
        expect(voiceOf()).toEqual({ keep: expect.any(Function) })
    })

    it('keeps a voice message that could not leave in sight behind a question, which is answered first', async () => {
        const { transcribeRecording } = jest.requireMock<{ transcribeRecording: jest.Mock }>('@/api/uploads')
        transcribeRecording.mockRejectedValueOnce(new TypeError('Network request failed'))
        await openPane()
        const voice = voiceOf()
        if (!voice || !('keep' in voice)) throw new Error('A voice message is kept')
        await act(async () => voice.keep({ uri: 'file:///cache/take.m4a', durationMs: 1200, levels: [0.2] }))
        expect(screen.getByText('Not sent')).toBeTruthy()
        expect(screen.getByLabelText('Send the recording')).toBeEnabled()

        await screen.unmount()
        chatIs({ messages: [...conversation, asking] })
        await openPane({ status: 'awaiting_question' })
        expect(screen.getByText('Not sent')).toBeTruthy()
        expect(screen.getByLabelText('Send the recording')).toBeDisabled()
        await fireEvent.press(screen.getByLabelText('Discard recording'))
        expect(screen.queryByText('Not sent')).toBeNull()
        dropKeptRecordings(() => true)
    })
})

// A run that ends moves the plan's limits, so the chat reads the model chip's rings again, as the web does.
describeOnIos('a run that ends', () => {
    const runEnds = async (error?: Error) => {
        const onRunFinished = jest.fn()
        chatIs({ busy: true, status: 'streaming' })
        await openPane({ onRunFinished })
        await act(async () => mockChat.set({ ...mockChat.state, busy: false, status: 'ready', error }))
        return onRunFinished
    }

    it('reads the model again once the run is over', async () => {
        expect(await runEnds()).toHaveBeenCalledTimes(1)
    })

    it('leaves it as it was when the run failed', async () => {
        expect(await runEnds(new Error('engine_down'))).not.toHaveBeenCalled()
    })
})
