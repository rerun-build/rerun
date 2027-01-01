import { describe, expect, it, vi } from 'vitest'

import { parseAttachments } from './chat-attachments.js'
import { parseQuote } from './chat-quote.js'
import { isVoiceDraftInThread, isVoiceDraftText, mayOpenOnVoiceDraft, prepareVoiceDraft, timesJustSaid, voiceDraftStanding, voiceDraftText, type KeptVoice } from './voice-draft.js'
import { decodePeaks, encodePeaks, parseVoiceMessage } from './voice.js'

const draft: KeptVoice = { keepsAudio: true, path: 'chat-uploads/a-voice.webm', transcript: 'Send both quotes', durationMs: 14_000, peaks: [0.2, 0.8], attachments: [], quote: null }
const said = (text: string, role = 'user') => ({ role, parts: [{ type: 'text', text }] })

describe('the message of a kept recording', () => {
    it('waits for both the audio and the words', () => {
        expect(voiceDraftText({ ...draft, path: undefined })).toBeNull()
        expect(voiceDraftText({ ...draft, transcript: undefined })).toBeNull()
        expect(parseVoiceMessage(voiceDraftText(draft)!)).toMatchObject({ transcript: 'Send both quotes', src: draft.path, durationMs: 14_000 })
    })

    it('needs only the words when the audio stays on the device', () => {
        expect(voiceDraftText({ ...draft, keepsAudio: false, path: undefined })).toBe('Send both quotes')
    })

    it('leaves with its quote at the head and its files at the end', () => {
        const text = voiceDraftText({ ...draft, attachments: ['chat-uploads/q.pdf'], quote: { from: 'Closer', messageId: 'm1', text: 'the yearly plan' } })!
        const quoted = parseQuote(text)!
        expect(quoted.quote.text).toBe('the yearly plan')
        const attached = parseAttachments(quoted.text)!
        expect(attached.paths).toEqual(['chat-uploads/q.pdf'])
        expect(parseVoiceMessage(attached.text)?.src).toBe(draft.path)
    })

    it('draws the same bars once sent as while kept', () => {
        const kept = decodePeaks(encodePeaks(Array.from({ length: 900 }, (_, i) => (i % 40) / 40)))
        expect(parseVoiceMessage(voiceDraftText({ ...draft, peaks: kept })!)?.peaks).toEqual(kept)
    })
})

describe('getting a kept recording ready', () => {
    const bare: KeptVoice = { ...draft, path: undefined, transcript: undefined }
    const shelf = (first: KeptVoice) => {
        let kept: KeptVoice | undefined = first
        return {
            read: () => kept,
            keep: (change: Partial<KeptVoice>) => void (kept &&= { ...kept, ...change }),
            throwAway: () => (kept = undefined),
            upload: vi.fn(async () => draft.path!),
            transcribe: vi.fn(async () => draft.transcript!),
        }
    }

    it('gives its message and remembers it may have left', async () => {
        const work = shelf(bare)
        expect(await prepareVoiceDraft(work)).toBe(voiceDraftText(draft))
        expect(work.read()).toMatchObject({ path: draft.path, transcript: draft.transcript, mayHaveLeft: true })
    })

    it('keeps what one brought when the other failed, and only asks for the rest', async () => {
        const work = shelf(bare)
        work.upload.mockRejectedValueOnce(new Error('cut'))
        await expect(prepareVoiceDraft(work)).rejects.toThrow('cut')
        expect(work.read()).toMatchObject({ path: undefined, transcript: draft.transcript })
        expect(work.read()?.mayHaveLeft).toBeUndefined()
        await prepareVoiceDraft(work)
        expect(work.upload).toHaveBeenCalledTimes(2)
        expect(work.transcribe).toHaveBeenCalledOnce()
    })

    it('leaves the audio on the device when only the words travel', async () => {
        const work = shelf({ ...bare, keepsAudio: false })
        expect(await prepareVoiceDraft(work)).toBe(draft.transcript)
        expect(work.upload).not.toHaveBeenCalled()
    })

    it('has no message when nothing was heard or it was thrown away meanwhile', async () => {
        const silent = shelf(bare)
        silent.transcribe.mockResolvedValue('')
        expect(await prepareVoiceDraft(silent)).toBeNull()
        const gone = shelf(bare)
        gone.upload.mockImplementation(async () => {
            gone.throwAway()
            return draft.path!
        })
        expect(await prepareVoiceDraft(gone)).toBeNull()
    })
})

describe('a thread a kept recording may have opened', () => {
    it('opens with its words, whole or cut short by the hub', () => {
        const long = { ...draft, transcript: `${'Send both quotes. '.repeat(40)}` }
        expect(mayOpenOnVoiceDraft(draft, 'Send both quotes')).toBe(true)
        expect(mayOpenOnVoiceDraft(long, long.transcript.trim().slice(0, 300))).toBe(true)
    })

    it('is no other thread, nor one that says nothing of how it opened', () => {
        expect(mayOpenOnVoiceDraft(draft, 'Send the invoice')).toBe(false)
        expect(mayOpenOnVoiceDraft(draft, null)).toBe(false)
        expect(mayOpenOnVoiceDraft(draft, '')).toBe(false)
        expect(mayOpenOnVoiceDraft({ ...draft, transcript: undefined }, 'Send both quotes')).toBe(false)
    })
})

describe('a kept recording the conversation already holds', () => {
    it('is found by its audio, wherever it is', () => {
        const messages = [said(voiceDraftText(draft)!), said('On it', 'assistant'), said('Thanks')]
        expect(isVoiceDraftInThread(draft, messages)).toBe(true)
        expect(isVoiceDraftInThread({ ...draft, path: 'chat-uploads/b-voice.webm' }, messages)).toBe(false)
    })

    it('is found once the app reads it back, its marker lifted into the metadata', () => {
        const readBack = (src: string) => ({ role: 'user', parts: [], metadata: { voice: { transcript: 'Send both quotes', src, durationMs: 14_000 } } })
        expect(isVoiceDraftInThread(draft, [readBack(draft.path!)])).toBe(true)
        expect(isVoiceDraftInThread(draft, [readBack('chat-uploads/b-voice.webm')])).toBe(false)
        expect(isVoiceDraftInThread({ ...draft, path: undefined }, [said('hello')])).toBe(false)
    })

    it('is not found before it has its audio and its words', () => {
        expect(isVoiceDraftInThread({ ...draft, path: undefined, transcript: undefined }, [said('')])).toBe(false)
    })

    it('without audio, is only what the person said last', () => {
        const spoken = { ...draft, keepsAudio: false, path: undefined, transcript: 'yes', saidBefore: 0 }
        expect(isVoiceDraftInThread(spoken, [said('yes'), said('Done', 'assistant'), said('and now?')])).toBe(false)
        expect(isVoiceDraftInThread(spoken, [said('and now?'), said('yes'), said('Done', 'assistant')])).toBe(true)
        expect(isVoiceDraftText(spoken, 'yes, but later')).toBe(false)
    })

    it('without audio, is not the same words said before it was handed over', () => {
        const again = { ...draft, keepsAudio: false, path: undefined, transcript: 'continue', mayHaveLeft: true }
        const answered = [said('continue'), said('Done', 'assistant')]
        expect(isVoiceDraftInThread(again, answered)).toBe(false)
        const handedOver = { ...again, saidBefore: timesJustSaid(answered, 'continue') }
        expect(isVoiceDraftInThread(handedOver, answered)).toBe(false)
        expect(isVoiceDraftInThread(handedOver, [...answered, said('continue')])).toBe(true)
    })

    it('counts how many times in a row the same words were just said', () => {
        expect(timesJustSaid([], 'yes')).toBe(0)
        expect(timesJustSaid([said('yes'), said('no'), said('yes'), said('Done', 'assistant'), said(' yes ')], 'yes')).toBe(2)
        expect(timesJustSaid([said('yes'), said('no')], 'yes')).toBe(0)
    })
})

describe('where a kept recording stands', () => {
    const mine = said(voiceDraftText(draft)!)
    const reply = said('On it', 'assistant')
    const nothingQueued = { queued: [], messages: [mine] }

    it('waits while the conversation knows nothing of it', () => {
        expect(voiceDraftStanding(draft, { messages: [said('hello'), reply], queued: [{ text: 'later' }], status: 'ready' })).toBe('waiting')
        expect(voiceDraftStanding(draft, { messages: [], queued: [], status: 'error' })).toBe('waiting')
    })

    it('is out once it waits in the queue or is being answered', () => {
        expect(voiceDraftStanding(draft, { messages: [], queued: [{ text: voiceDraftText(draft)! }], status: 'error' })).toBe('out')
        expect(voiceDraftStanding(draft, { ...nothingQueued, status: 'streaming' })).toBe('out')
        expect(voiceDraftStanding(draft, { ...nothingQueued, messages: [mine, reply], status: 'ready' })).toBe('out')
    })

    it('is only shown until the hub has answered, and failed when it never reached it', () => {
        expect(voiceDraftStanding(draft, { ...nothingQueued, status: 'submitted' })).toBe('shown')
        expect(voiceDraftStanding(draft, { ...nothingQueued, status: 'ready' })).toBe('shown')
        expect(voiceDraftStanding(draft, { ...nothingQueued, status: 'error' })).toBe('failed')
    })
})
