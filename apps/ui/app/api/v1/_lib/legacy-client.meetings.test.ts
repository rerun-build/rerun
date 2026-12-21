import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildMeetingWakeMessage, type ConversationMessage } from '@rerun/contracts'

import { messagesForClient } from './legacy-client'

const request = (client?: string) => new Request('https://app.rerun.build/api/v1/agents/a1', { headers: client ? { 'x-rerun-client': client } : {} })

afterEach(() => vi.unstubAllEnvs())

describe('the messages a video call wakes a coworker with', () => {
    const wake: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildMeetingWakeMessage({ meetingId: 'm1', reason: 'end', report: 'The call is over.' }) }] }
    const answer: ConversationMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'The summary is on the card.' }] }

    it('are left out for a build from before the meeting card, and kept for the builds that hide them', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) expect(messagesForClient(request(client), [wake, answer]).map(message => message.id)).toEqual(['a1'])
        vi.stubEnv('MOBILE_IOS_MEETING_BUILD', '52')
        expect(messagesForClient(request('ios/1.1.0 (52)'), [wake, answer]).map(message => message.id)).toEqual(['u1', 'a1'])
    })
})
