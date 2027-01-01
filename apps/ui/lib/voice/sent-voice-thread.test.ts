import { voiceDraftText, type KeptVoice } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({ readBootPartFor: vi.fn() }))
vi.mock('@/lib/boot/read-boot-part', () => boot)
const snapshot = vi.hoisted(() => ({ fetchSessionTail: vi.fn() }))
vi.mock('@/lib/chat/session-snapshot', () => snapshot)

const { findSentVoiceThread } = await import('./sent-voice-thread')

const voice: KeptVoice = { keepsAudio: true, path: 'chat-uploads/a-voice.webm', transcript: 'Send both quotes', durationMs: 1200, peaks: [0.5], attachments: [], quote: null }
const thread = (id: string, firstMessage: string | null) => ({ id, title: `Title ${id}`, firstMessage })
const said = (text: string) => ({ messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }] })

beforeEach(() => {
    boot.readBootPartFor.mockReset()
    snapshot.fetchSessionTail.mockReset()
})

describe('the thread a voice message already opened', () => {
    it('is the one that holds its audio, not one that only starts with the same words', async () => {
        boot.readBootPartFor.mockResolvedValue({ threads: [thread('other', 'Hello'), thread('typed', 'Send both quotes'), thread('spoken', 'Send both quotes')], before: null })
        snapshot.fetchSessionTail.mockImplementation(async (id: string) => said(id === 'spoken' ? voiceDraftText(voice)! : 'Send both quotes'))
        expect(await findSentVoiceThread('scout', voice)).toMatchObject({ id: 'spoken' })
        expect(snapshot.fetchSessionTail.mock.calls.map(([id]) => id)).toEqual(['typed', 'spoken'])
    })

    it('is nowhere when no thread opens on those words', async () => {
        boot.readBootPartFor.mockResolvedValue({ threads: [thread('other', 'Hello'), thread('started', null)], before: null })
        expect(await findSentVoiceThread('scout', voice)).toBeNull()
        expect(snapshot.fetchSessionTail).not.toHaveBeenCalled()
    })

    it('is unknown when the threads, or the one that looks like it, could not be read', async () => {
        boot.readBootPartFor.mockResolvedValueOnce(null)
        await expect(findSentVoiceThread('scout', voice)).rejects.toThrow()
        boot.readBootPartFor.mockResolvedValueOnce({ threads: [thread('spoken', 'Send both quotes')], before: null })
        snapshot.fetchSessionTail.mockResolvedValue(null)
        await expect(findSentVoiceThread('scout', voice)).rejects.toThrow()
    })
})
