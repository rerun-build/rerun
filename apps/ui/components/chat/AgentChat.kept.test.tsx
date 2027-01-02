// @vitest-environment happy-dom
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { ASKED, EMPTY_SNAPSHOT, fakeChat, find, history, leave, mount, said, settle, setUpAgentChat, shownIds, tearDownAgentChat, type Props, ui } from './agent-chat.harness'
import type { UIMessage } from 'ai'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// RER-2150: coming back to a coworker started its conversation over from a skeleton.
describe('AgentChat opened again', () => {
    beforeEach(setUpAgentChat)
    afterEach(tearDownAgentChat)

    const SHOWN = [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')]
    const ALERTED = [said('engine-u1', 'user', 'Watch it'), { id: 'engine-a1', role: 'assistant', parts: [{ type: 'tool-notify_user', toolCallId: 'call-alert', state: 'output-available', input: { message: 'It broke', kind: 'info' }, output: {} }] } as unknown as UIMessage]

    // Shown once, left, then opened again while its read is held.
    async function comeBack(messages: UIMessage[], overrides: Partial<Props> = {}) {
        history.fetchSessionSnapshot.mockResolvedValue({ ...EMPTY_SNAPSHOT, messages })
        await mount(overrides)
        leave()
        let answer: (snapshot: unknown) => void = () => {}
        history.fetchSessionSnapshot.mockReturnValue(new Promise(resolve => (answer = resolve)))
        await mount(overrides)
        return async (snapshot: unknown) => {
            await act(async () => answer(snapshot))
            await settle()
        }
    }

    it('opens on what it last held at once, then on what was read', async () => {
        const answer = await comeBack(SHOWN)
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1'])
        expect(find('[data-skeleton]')).toBeNull()
        expect(find('[data-empty]')).toBeNull()

        await answer({ ...EMPTY_SNAPSHOT, messages: [...SHOWN, said('engine-u2', 'user', 'From the phone')] })
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1', 'engine-u2'])
    })

    it('keeps a message sent while it is read again, once', async () => {
        const answer = await comeBack(SHOWN)
        await act(async () => fakeChat.update({ status: 'submitted', messages: [said('sent', 'user', 'And now?')] }))
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1', 'sent'])

        await answer({ ...EMPTY_SNAPSHOT, messages: [...SHOWN, said('engine-u2', 'user', 'And now?')] })
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1', 'sent'])
    })

    it('shows the conversation once when another read brought it back first', async () => {
        const answer = await comeBack(SHOWN)
        const caughtUp = [...SHOWN, said('engine-u2', 'user', 'From the phone')]
        await act(async () => fakeChat.update({ messages: caughtUp }))

        await answer({ ...EMPTY_SNAPSHOT, messages: SHOWN })
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1', 'engine-u2'])
    })

    it('stays on it when the read fails, and leaves it once the conversation is out of reach', async () => {
        const failed = await comeBack(SHOWN)
        await failed({ ...EMPTY_SNAPSHOT, unread: true })
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1'])
        expect(find('[data-empty]')).toBeNull()
        leave()

        const refused = await comeBack(SHOWN)
        await refused(EMPTY_SNAPSHOT)
        expect(shownIds()).toEqual([])
        leave()
        await mount()
        expect(shownIds()).toEqual([])
    })

    it('marks an alert read on the conversation as it stands only', async () => {
        const onAlertSeen = vi.fn()
        const answer = await comeBack(ALERTED, { alertPending: true, onAlertSeen })
        expect(shownIds()).toEqual(['engine-u1', 'engine-a1'])
        expect(onAlertSeen).toHaveBeenCalledTimes(1)

        await answer({ ...EMPTY_SNAPSHOT, messages: ALERTED })
        expect(onAlertSeen).toHaveBeenCalledTimes(2)
    })

    it('offers a card to answer once it is read again, and draws nothing in its place until then', async () => {
        const answer = await comeBack(ASKED)
        expect(find('[data-hitl="question"]')).toBeNull()
        expect(ui.transcript!.pendingHitlToolCallId).toBe('call-ask')
        await answer({ ...EMPTY_SNAPSHOT, messages: ASKED })
        expect(find('[data-hitl="question"]')).not.toBeNull()
    })
})
