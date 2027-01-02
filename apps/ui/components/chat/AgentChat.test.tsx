// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { actions, ASKED, click, composer, EMPTY_SNAPSHOT, fakeChat, find, history, mount, post, REFUSED, said, seen, settle, setUpAgentChat, shownIds, SPEND_ASKED, TAKEOVER_ASKED, tearDownAgentChat, ui } from './agent-chat.harness'
import { HITL_CANCELLED } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { act, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('AgentChat', () => {
    beforeEach(setUpAgentChat)
    afterEach(tearDownAgentChat)

    it('opens on the last turns of the conversation and reads older ones as the person scrolls up', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')], olderCursor: 'cursor-1' })
        history.fetchSessionPage.mockResolvedValue({ messages: [said('engine-u0', 'user', 'Earlier')], olderCursor: null })
        await mount()

        expect(history.fetchSessionSnapshot).toHaveBeenCalledWith('session-1')
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1'])
        expect(ui.edge!.olderLeft).toBe(true)

        await act(async () => (ui.edge!.onLoad as () => void)())
        await settle()

        expect(history.fetchSessionPage).toHaveBeenCalledWith('session-1', 'engine-u1')
        expect(shownIds()[0]).toBe('engine-u0')
    })

    it('reads the conversation only while it is on screen, not behind another coworker', async () => {
        const { rerender } = await mount({ onScreen: false })
        expect(seen.view).not.toHaveBeenCalled()

        await rerender({ onScreen: true })
        expect(seen.view).toHaveBeenCalledExactlyOnceWith('session-1')
        expect(seen.leave).not.toHaveBeenCalled()

        await rerender({ onScreen: false })
        expect(seen.leave).toHaveBeenCalledTimes(1)
    })

    it("offers to start General over under its context gauge, told how full the context is; a thread's gauge offers nothing", async () => {
        const answered = { id: 'engine-a1', role: 'assistant', parts: [{ type: 'text', text: 'Done' }], metadata: { usage: { inputTokens: 174_000, context: { usedTokens: 174_000, maxTokens: 200_000 } }, model: 'gpt-5', provider: 'openai' } } as UIMessage
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Report'), answered] })
        const generalReset = { request: vi.fn(), reportContext: vi.fn() }
        const { rerender } = await mount({ generalReset })

        expect(generalReset.reportContext).toHaveBeenLastCalledWith(87)
        const gauge = () => ui.composer!.contextSlot as ReactElement<{ action?: ReactElement<{ onReset: () => void }> }>
        gauge().props.action!.props.onReset()
        expect(generalReset.request).toHaveBeenCalledTimes(1)

        await rerender({ generalReset: undefined })
        expect(gauge().props.action).toBeFalsy()
    })

    it('sends a typed message signed by its author, and only once while the first has not left', async () => {
        await mount()
        act(() => {
            composer().onSend('Hello')
            composer().onSend('Hello')
        })
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(1)
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Hello', metadata: { authorId: 'user-1' } }, undefined)
    })

    it('posts only the new message with the coworker, the conversation and the model, and adopts the conversation the hub opened', async () => {
        const onSessionCreated = vi.fn()
        const onSessionInserted = vi.fn()
        await mount({ sessionId: null, onSessionCreated, onSessionInserted })

        const { url, body } = await post('Hi', { 'X-Session-Id': 'session-new', 'X-Run-Id': 'run-1' })

        expect(url).toBe('/api/chat')
        expect(body).toMatchObject({ agentId: 'agent-1', sessionId: null, text: 'Hi' })
        expect(body).not.toHaveProperty('messages')
        expect(onSessionCreated).toHaveBeenCalledWith('session-new')
        expect(onSessionInserted).toHaveBeenCalledWith({ id: 'session-new', agentId: 'agent-1', originAgentId: null, status: 'working' })

        const target = ui.reconnect!()
        expect(target?.runId).toBe('run-1')
        await target!.getRun()
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
    })

    it('gives a typed message the conversation refused back to the composer', async () => {
        await mount()
        act(() => composer().onSend('Hello'))
        await act(async () => fakeChat.update({ status: 'error', error: REFUSED }))

        expect(ui.composerHandle.restore).toHaveBeenCalledWith('Hello')
    })

    it('holds a message while the coworker works, sends it once it is free, and puts it back first in line when refused', async () => {
        const onMessageSent = vi.fn()
        const chat = await mount({ sessionWorking: true, onMessageSent })

        act(() => composer().queue.enqueue('Later'))
        expect(composer().queue.items.map(item => item.text)).toEqual(['Later'])
        expect(fakeChat.sendMessage).not.toHaveBeenCalled()

        await chat.rerender({ sessionWorking: false })
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Later', metadata: { authorId: 'user-1' } }, { body: { queued: true } })
        expect(composer().queue.items).toEqual([])
        expect(onMessageSent).toHaveBeenCalled()

        // Another device started a run meanwhile: the board reads the conversation as working again.
        await chat.rerender({ sessionWorking: true })
        await act(async () => fakeChat.update({ status: 'error', error: REFUSED }))
        expect(composer().queue.items.map(item => item.text)).toEqual(['Later'])
        expect(ui.composerHandle.restore).not.toHaveBeenCalled()
        expect(fakeChat.clearError).toHaveBeenCalled()
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(1)

        // RER-1768: the refusal does not hold the queue for good, the message leaves again once that run ends.
        await chat.rerender({ sessionWorking: false })
        expect(fakeChat.sendMessage).toHaveBeenCalledTimes(2)
        expect(fakeChat.sendMessage).toHaveBeenLastCalledWith({ text: 'Later', metadata: { authorId: 'user-1' } }, { body: { queued: true } })
    })

    it('stops the run on the engine, the conversation with it', async () => {
        const onSessionStatusChange = vi.fn()
        await mount({ onSessionStatusChange })
        await post('Hi', { 'X-Run-Id': 'run-1' })

        await act(async () => composer().onStop())
        await settle()

        expect(fakeChat.stop).toHaveBeenCalled()
        expect(onSessionStatusChange).toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.finalizeSessionAction).toHaveBeenCalledWith('session-1', 'idle')
        // One call: a browser runs its server actions one after the other, so two would add their waits up.
        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-1' })
        expect(actions.cancelRunAction).not.toHaveBeenCalled()
    })

    it('waits for the hub to name a run it just started before stopping it', async () => {
        await mount()
        let answer: (res: Response) => void = () => {}
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => (answer = resolve))))
        const transport = fakeChat.options!.transport as { sendMessages: (options: Record<string, unknown>) => Promise<unknown> }
        let sent: Promise<unknown> = Promise.resolve()
        await act(async () => {
            sent = transport.sendMessages({ chatId: 'chat-tab-1', messages: [said('m1', 'user', 'Hi')], abortSignal: undefined, trigger: 'submit-message', messageId: undefined })
        })

        await act(async () => composer().onStop())
        expect(actions.cancelSessionRunsAction).not.toHaveBeenCalled()

        await act(async () => {
            answer(new Response(new ReadableStream({ start: controller => controller.close() }), { headers: { 'X-Run-Id': 'run-2' } }))
            await sent
        })
        await settle()

        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-2' })
    })

    it('waits for the name of the next run too, while the tab still holds the id of the one before', async () => {
        await mount()
        await post('Hi', { 'X-Run-Id': 'run-1' })
        let answer: (res: Response) => void = () => {}
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => (answer = resolve))))
        const transport = fakeChat.options!.transport as { sendMessages: (options: Record<string, unknown>) => Promise<unknown> }
        let sent: Promise<unknown> = Promise.resolve()
        await act(async () => {
            sent = transport.sendMessages({ chatId: 'chat-tab-1', messages: [said('m2', 'user', 'And now?')], abortSignal: undefined, trigger: 'submit-message', messageId: undefined })
        })

        await act(async () => composer().onStop())
        expect(actions.cancelSessionRunsAction).not.toHaveBeenCalled()

        await act(async () => {
            answer(new Response(new ReadableStream({ start: controller => controller.close() }), { headers: { 'X-Run-Id': 'run-2' } }))
            await sent
        })
        await settle()

        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', { agentId: 'agent-1', runId: 'run-2' })
    })

    it('says so when a run of the conversation did not stop, leaves it working and follows the run again', async () => {
        const { toast } = await import('sonner')
        const onSessionStatusChange = vi.fn()
        await mount({ onSessionStatusChange })
        await post('Hi', { 'X-Run-Id': 'run-1' })
        actions.cancelSessionRunsAction.mockResolvedValueOnce(false)
        actions.getRunAction.mockResolvedValueOnce({ status: 'running' })

        await act(async () => composer().onStop())
        await settle()

        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(onSessionStatusChange).not.toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.finalizeSessionAction).not.toHaveBeenCalledWith('session-1', 'idle')
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
        expect(fakeChat.resumeStream).toHaveBeenCalled()
    })

    it('shows the question the coworker stopped on in place of the composer, and answers it with a message', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()

        expect(find('[data-hitl="question"]')).not.toBeNull()
        expect(find('[data-composer]')).toBeNull()
        expect(ui.transcript!.pendingHitlToolCallId).toBe('call-ask')

        await click('[data-action="answer"]')
        // It names its card: the hub refuses it once answered elsewhere (RER-1510).
        expect(fakeChat.sendMessage).toHaveBeenCalledWith({ text: 'Small', metadata: { authorId: 'user-1' } }, { body: { answering: 'call-ask' } })
    })

    it('keeps a voice message that could not leave in sight behind a question, which is answered first', async () => {
        const { dropKeptRecordings, keepRecording } = await import('@/lib/voice/kept-recordings')
        const kept = { id: 'v1', userId: 'user-1', workspaceId: 'workspace-1' as unknown as number, conversation: 'session-1', createdAt: 1, blob: new Blob(['audio']), format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' }, durationMs: 1200, peaks: [0.5], keepsAudio: true, attachments: [], quote: null }
        await keepRecording(kept)
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()
        expect(ui.voice).toMatchObject({ drafts: [{ id: 'v1' }], send: undefined })
        await act(async () => dropKeptRecordings(() => true))
    })

    // RER-1598: a Send now left the session idle on the board, and Realtime never told it the next turn stopped on a card.
    it('shows the card of a turn this tab sent after the conversation read as idle', async () => {
        await mount({ sessionIdle: true })

        await act(async () => fakeChat.update({ status: 'submitted' }))
        await act(async () => fakeChat.update({ status: 'ready', messages: ASKED }))
        await settle()

        expect(find('[data-hitl="question"]')).not.toBeNull()
        expect(find('[data-composer]')).toBeNull()
    })

    it('keeps a card closed while the conversation reads as idle: on opening, and once it closes elsewhere after a turn of this tab', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        const chat = await mount({ sessionIdle: true })
        expect(find('[data-hitl="question"]')).toBeNull()

        await act(async () => fakeChat.update({ status: 'submitted' }))
        await act(async () => fakeChat.update({ status: 'ready' }))
        await chat.rerender({ sessionIdle: false })
        expect(find('[data-hitl="question"]')).not.toBeNull()

        await chat.rerender({ sessionIdle: true })
        expect(find('[data-hitl="question"]')).toBeNull()
    })

    it('answers a spend card naming the card it answers', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: SPEND_ASKED })
        await mount()

        await click('[data-action="approve-spend"]')
        await settle()
        expect(fakeChat.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('Enrich 40 leads') }), { body: { answering: 'call-spend' } })
    })

    it('leaves the spend card out once the organization closed the credits', async () => {
        ui.features.credits = false
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: SPEND_ASKED })
        await mount()
        await settle()
        ui.features.credits = true

        expect(find('[data-action="approve-spend"]')).toBeNull()
    })

    // RER-1775: its takeover.ended webhook carries the card's request_id.
    it.each([
        ['handed back', 'takeover-done', 'Handed back'],
        ['left to the coworker', 'takeover-skip', HITL_CANCELLED.takeover],
    ])('answers a takeover naming its card, %s', async (_, action, text) => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: TAKEOVER_ASKED })
        await mount()

        await click(`[data-action="${action}"]`)
        expect(fakeChat.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ text }), { body: { answering: 'call-takeover' } })
    })

    it('closing the question ends the run instead of answering it', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: ASKED })
        await mount()

        await click('[data-action="dismiss"]')

        expect(find('[data-hitl="question"]')).toBeNull()
        expect(fakeChat.stop).toHaveBeenCalled()
        expect(actions.cancelSessionRunsAction).toHaveBeenCalledWith('session-1', undefined)
        expect(fakeChat.sendMessage).not.toHaveBeenCalled()
    })

    it('says why a coworker turned the message away, and Retry sends the failed turn again', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'On it')] })
        await mount()
        await act(async () => fakeChat.update({ status: 'error', error: new Error('Coworker not configured or not found') }))

        expect(find('[data-notice="generic"]')).not.toBeNull()
        await click('[data-action="retry"]')
        expect(fakeChat.regenerate).toHaveBeenCalledWith({ messageId: 'engine-u1' })
    })

    it('shows the credit notice when the Rerun credit refused the turn', async () => {
        await mount()
        await act(async () => fakeChat.update({ status: 'error', error: new Error('Payment Required') }))

        expect(find('[data-notice="budget"]')).not.toBeNull()
    })

    it('shows the failure of a run that ended while nobody watched, read back with the conversation', async () => {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages: [said('engine-u1', 'user', 'Hi')], lastError: 'Provider returned error' })
        await mount()

        expect(find('[data-notice="provider_error"]')).not.toBeNull()
    })

    it('attaches to the run the conversation was opened on and replays its stream', async () => {
        history.fetchSessionTail.mockResolvedValue({ messages: [said('engine-u1', 'user', 'Write the brief')], olderCursor: null, from: null })
        actions.getRunAction.mockResolvedValueOnce({ status: 'running' })
        await mount({ initialRunId: 'run-1' })

        expect(history.fetchSessionSnapshot).not.toHaveBeenCalled()
        expect(history.fetchSessionTail).toHaveBeenCalled()
        expect(shownIds()).toEqual(['engine-u1'])
        expect(actions.getRunAction).toHaveBeenCalledWith('agent-1', 'run-1')
        expect(fakeChat.resumeStream).toHaveBeenCalled()
    })
})
