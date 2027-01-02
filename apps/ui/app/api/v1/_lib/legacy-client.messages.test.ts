import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCallEndMessage, buildForkedFromMessage, buildThreadNoteMessage, prependQuote, QUOTE_FROM_USER, serializeServiceSetupResult, type ConversationMessage } from '@rerun/contracts'

import { messagesForClient } from './legacy-client'

const request = (client?: string) => new Request('https://app.rerun.build/api/v1/agents/a1', { headers: client ? { 'x-rerun-client': client } : {} })

afterEach(() => vi.unstubAllEnvs())

describe('messagesForClient', () => {
    const quote = { from: 'Nova', messageId: 'engine-a1', text: 'The split:\n\n7 are hiring right now' }
    const reply: ConversationMessage = { id: 'u2', role: 'user', parts: [{ type: 'text', text: prependQuote('Which ones?', quote) }] }
    const ownPassage: ConversationMessage = { id: 'u3', role: 'user', parts: [{ type: 'text', text: prependQuote('', { ...quote, from: QUOTE_FROM_USER }) }] }
    const answer: ConversationMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'On it.' }] }
    const messages = [reply, ownPassage, answer]

    it('sends a build from before quotes the passage as a markdown quote', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            const [quoted, own, untouched] = messagesForClient(request(client), messages)
            expect(quoted.parts).toEqual([{ type: 'text', text: '> **Nova** · The split: · 7 are hiring right now\n\nWhich ones?' }])
            expect(own.parts).toEqual([{ type: 'text', text: '> The split: · 7 are hiring right now' }])
            expect(untouched).toBe(answer)
        }
    })

    it('hands the quote as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_QUOTE_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_QUOTE_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_SERVICE_COMPUTER_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_SERVICE_COMPUTER_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_FORKED_FROM_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_FORKED_FROM_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_CALL_END_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_CALL_END_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_CONVERSATION_LINK_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_CONVERSATION_LINK_BUILD', '19')
        vi.stubEnv('MOBILE_IOS_THREAD_NOTE_BUILD', '52')
        vi.stubEnv('MOBILE_ANDROID_THREAD_NOTE_BUILD', '19')
        expect(messagesForClient(request('ios/1.1.0 (52)'), messages)).toBe(messages)
        expect(messagesForClient(request('android/1.1.0 (19)'), messages)).toBe(messages)
        expect(messagesForClient(request('ios/1.0.9 (51)'), messages)[0].parts[0]).toMatchObject({ text: expect.stringMatching(/^> \*\*Nova\*\*/) })
    })
})

describe('the conversations a coworker found', () => {
    const shown = { status: 'shown', conversations: [{ id: 'row-1', title: 'Weekly Stripe report', updatedAt: '2026-12-22T09:00:00Z' }, { id: 'row-2', title: 'Old Stripe test', updatedAt: '2026-11-02T09:00:00Z', archived: true }] }
    const step = { type: 'tool-rerun_hub_show_conversations', toolCallId: 'c1', state: 'output-available', input: { sessionIds: ['e1', 'e2'] }, output: shown }
    const answer: ConversationMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Here they are.' }, step] }

    it('reads as their titles under the step to a build from before the cards', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [answer])[0].parts).toEqual([{ type: 'text', text: 'Here they are.' }, step, { type: 'text', text: '- **Weekly Stripe report**\n- **Old Stripe test**' }])
        }
    })

    it('stays the cards from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_CONVERSATION_LINK_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_CONVERSATION_LINK_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [answer])[0].parts).toEqual(answer.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [answer])[0].parts).toEqual(answer.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [answer])[0].parts).toHaveLength(3)
    })
})

describe('the line a forked thread opens on', () => {
    const opening: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildForkedFromMessage({ sessionId: 's-origin', title: 'Weekly agency follow-up' }) }] }

    it('reads in words to a build from before forks', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [opening])[0].parts).toEqual([{ type: 'text', text: 'Forked from **Weekly agency follow-up**' }])
        }
    })

    it('stays a block from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_FORKED_FROM_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_FORKED_FROM_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [opening])[0].parts).toEqual(opening.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [opening])[0].parts).toEqual(opening.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [opening])[0].parts[0]).toMatchObject({ text: 'Forked from **Weekly agency follow-up**' })
    })
})

describe('the end of a task sent to another coworker', () => {
    const woken: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildCallEndMessage({ coworker: 'Enrich and Sync', callSessionId: 's-call', state: 'failed', report: 'It ran out of credits.' }) }] }

    it('reads in words to a build from before the divider', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [woken])[0].parts).toEqual([{ type: 'text', text: '**Enrich and Sync**: failed\n\nIt ran out of credits.' }])
        }
    })

    it('stays a block from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_CALL_END_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_CALL_END_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [woken])[0].parts).toEqual(woken.parts)
        expect(messagesForClient(request('android/1.3.0 (50)'), [woken])[0].parts).toEqual(woken.parts)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [woken])[0].parts[0]).toMatchObject({ text: expect.stringMatching(/^\*\*Enrich and Sync\*\*: failed/) })
    })
})

describe('a note the coworker posted from another conversation', () => {
    const note: ConversationMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: buildThreadNoteMessage({ fromSessionId: 's-origin', text: 'This offer is withdrawn.' }) }], metadata: { authorId: 'member-1', createdAt: '2027-01-02T09:00:00Z' } }

    it('reads in words, signed by nobody, to a build from before it', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            expect(messagesForClient(request(client), [note])[0]).toEqual({ id: 'u1', role: 'user', parts: [{ type: 'text', text: '**From another conversation**\n\nThis offer is withdrawn.' }], metadata: { createdAt: '2027-01-02T09:00:00Z' } })
        }
    })

    it('stays a block from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_THREAD_NOTE_BUILD', '90')
        vi.stubEnv('MOBILE_ANDROID_THREAD_NOTE_BUILD', '50')
        expect(messagesForClient(request('ios/1.3.0 (90)'), [note])[0]).toEqual(note)
        expect(messagesForClient(request('android/1.3.0 (50)'), [note])[0]).toEqual(note)
        expect(messagesForClient(request('ios/1.2.9 (89)'), [note])[0].metadata).not.toHaveProperty('authorId')
    })
})

describe('an app the user chose to have done on the computer', () => {
    const text = serializeServiceSetupResult([
        { slug: 'whatsapp-pro', name: 'WhatsApp Pro', outcome: 'computer', site: 'WhatsApp Web' },
        { slug: 'gmail', name: 'Gmail', outcome: 'connected' },
    ])
    const messages: ConversationMessage[] = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text }] }]

    it('reads as skipped to a build from before the choice', () => {
        for (const client of [undefined, 'ios/1.0.9 (51)', 'android/1.0.9 (18)']) {
            const [reply] = messagesForClient(request(client), messages)
            expect(reply.parts).toEqual([{ type: 'text', text: 'App setup result:\n- WhatsApp Pro: skipped\n- Gmail: connected\n\nPlease continue.' }])
        }
    })

    it('stays as it is from the build named for its platform', () => {
        vi.stubEnv('MOBILE_IOS_QUOTE_BUILD', '52')
        vi.stubEnv('MOBILE_IOS_SERVICE_COMPUTER_BUILD', '60')
        expect(messagesForClient(request('ios/1.2.0 (60)'), messages)[0].parts).toEqual(messages[0].parts)
        expect(messagesForClient(request('ios/1.1.0 (59)'), messages)[0].parts[0]).toMatchObject({ text: expect.stringContaining('- WhatsApp Pro: skipped') })
    })
})
