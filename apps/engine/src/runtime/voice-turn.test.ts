import { appendVoiceMarker, buildAttachmentsRef, buildVoiceMarker, appendAttachmentsRef, prependQuote } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { voiceMessageForModel, voiceTextForModel } from './voice-turn.js'

const marker = buildVoiceMarker({ src: 'chat-uploads/mx4r7ps3-skmow4-voice.m4a', durationMs: 22736, levels: [0.2, 0.6] })

describe('voiceTextForModel', () => {
    it('turns the marker into a note saying the text is already the transcript', () => {
        const text = voiceTextForModel(appendVoiceMarker('These drafts are too technical.', marker))
        expect(text).not.toContain('<voice')
        expect(text.startsWith('These drafts are too technical.\n\n[Voice message: the text above is already its transcript.')).toBe(true)
        expect(text).toContain('open the recording (chat-uploads/mx4r7ps3-skmow4-voice.m4a) only if the user asks about the audio itself')
    })

    it('keeps the files sent with the voice message at the end', () => {
        const ref = buildAttachmentsRef(['chat-uploads/a-brief.pdf'])
        const text = voiceTextForModel(appendAttachmentsRef(appendVoiceMarker('Read this', marker), ref))
        expect(text).not.toContain('<voice')
        expect(text.startsWith('Read this\n\n[Voice message:')).toBe(true)
        expect(text.endsWith(ref)).toBe(true)
    })

    it('keeps the passage a voice reply quotes', () => {
        const quoted = prependQuote(appendVoiceMarker('Shorter please', marker), { from: 'assistant', messageId: 'm1', text: 'A long draft' })
        const text = voiceTextForModel(quoted)
        expect(text).not.toContain('<voice')
        expect(text).toContain('A long draft')
        expect(text).toContain('Shorter please\n\n[Voice message:')
    })

    it('points at the recording when nothing was transcribed', () => {
        expect(voiceTextForModel(appendVoiceMarker('', marker))).toBe('[Voice message with no transcript: the recording is chat-uploads/mx4r7ps3-skmow4-voice.m4a.]')
    })

    it('leaves a message without a voice marker as it is', () => {
        expect(voiceTextForModel('write the <voice> section of the brief')).toBe('write the <voice> section of the brief')
        expect(voiceTextForModel('plain words')).toBe('plain words')
    })
})

describe('voiceMessageForModel', () => {
    it('rewrites the person’s words and leaves the context the engine appended alone', () => {
        const context = { type: 'text' as const, text: '<now>\n2026-12-01T13:50:19Z\n</now>', providerOptions: { rerun: { context: true } } }
        const turn = { role: 'user' as const, content: [{ type: 'text' as const, text: appendVoiceMarker('Too technical.', marker) }, context] }
        const sent = voiceMessageForModel(turn)
        expect(sent.content[0]).toEqual({ type: 'text', text: voiceTextForModel(turn.content[0].text) })
        expect(sent.content[1]).toBe(context)
    })

    it('never touches what the agent said, nor a message without a marker', () => {
        const answer = { role: 'assistant' as const, content: appendVoiceMarker('quoted back', marker) }
        expect(voiceMessageForModel(answer)).toBe(answer)
        const plain = { role: 'user' as const, content: [{ type: 'text' as const, text: 'hello' }] }
        expect(voiceMessageForModel(plain)).toBe(plain)
    })
})
