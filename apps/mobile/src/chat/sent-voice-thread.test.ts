import { FOREMAN_AGENT_ID, voiceDraftText, type KeptVoice } from '@rerun/contracts'

import { fetchConversationPage, fetchGeneralThreads } from '@/api/chat'
import type { Caller } from '@/api/client'
import { fetchForemanConversations } from '@/api/foreman'

import { findSentVoiceThread } from './sent-voice-thread'

jest.mock('@/api/chat', () => ({ fetchConversationPage: jest.fn(), fetchGeneralThreads: jest.fn() }))
jest.mock('@/api/foreman', () => ({ fetchForemanConversations: jest.fn() }))

const caller = {} as Caller
const voice: KeptVoice = { keepsAudio: true, path: 'chat-uploads/a.m4a', transcript: 'Send both quotes', durationMs: 1200, peaks: [0.5], attachments: [], quote: null }
const rows = (...threads: [string, string | null][]) => threads.map(([id, firstMessage]) => ({ id, firstMessage })) as never
const pageOf = (message: object) => ({ messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Send both quotes' }], ...message }] }) as never

beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(fetchConversationPage).mockImplementation(async (_caller, id) => pageOf(id === 'spoken' ? { metadata: { voice: { src: voice.path } } } : {}))
})

describe('the thread a voice message already opened', () => {
    it('is the one of the coworker that holds its audio', async () => {
        jest.mocked(fetchGeneralThreads).mockResolvedValue({ threads: rows(['other', 'Hello'], ['typed', 'Send both quotes'], ['spoken', 'Send both quotes']), before: null })
        expect(await findSentVoiceThread(caller, 'agent-1', voice)).toBe('spoken')
        expect(jest.mocked(fetchConversationPage).mock.calls.map(([, id]) => id)).toEqual(['typed', 'spoken'])
    })

    it('is looked for among the conversations of the Chief of Staff', async () => {
        jest.mocked(fetchForemanConversations).mockResolvedValue(rows(['general', null], ['spoken', 'Send both quotes']))
        jest.mocked(fetchConversationPage).mockResolvedValue(pageOf({ parts: [{ type: 'text', text: voiceDraftText(voice) }] }))
        expect(await findSentVoiceThread(caller, FOREMAN_AGENT_ID, voice)).toBe('spoken')
        expect(fetchGeneralThreads).not.toHaveBeenCalled()
    })

    it('is nowhere when no thread opens on those words, and unknown when they cannot be read', async () => {
        jest.mocked(fetchGeneralThreads).mockResolvedValueOnce({ threads: rows(['other', 'Hello']), before: null })
        expect(await findSentVoiceThread(caller, 'agent-1', voice)).toBeNull()
        jest.mocked(fetchGeneralThreads).mockRejectedValueOnce(new TypeError('Network request failed'))
        await expect(findSentVoiceThread(caller, 'agent-1', voice)).rejects.toThrow()
    })
})
