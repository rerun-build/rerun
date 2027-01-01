import { CALL_PICK_UP_MARKER } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SpeechEvents } from './speech-player'
import type { TurnRecorderEvents } from './turn-recorder'
import { WebCallSession, type WebCallConversation, type WebCallDeps } from './web-call'

type Message = { role: string; parts: { type: string; text?: string; state?: string }[] }

class FakeLine {
    said = ''
    queue: string[] = []
    closed = false
    constructor(readonly events: SpeechEvents) {}
    get idle() {
        return this.queue.length === 0
    }
    say(sentence: string) {
        this.said = `${this.said} ${sentence}`.trim()
        this.queue.push(sentence)
        if (this.queue.length === 1) this.events.onSaying?.(sentence)
    }
    finishSentence() {
        this.queue.shift()
        if (this.queue[0]) this.events.onSaying?.(this.queue[0])
        else this.events.onIdle?.()
    }
    close() {
        this.closed = true
        this.queue = []
    }
}

let mic: TurnRecorderEvents
let lines: FakeLine[]
let sent: string[]
let transcripts: string[]
let expected: readonly string[]
let micAllowed: boolean
const stop = vi.fn()
let accepts = true

function session() {
    const deps: WebCallDeps = {
        recorder: events => {
            mic = events
            return { start: async () => micAllowed, pause: () => {}, resume: () => {}, forget: () => {}, dispose: () => {} }
        },
        transcribe: async (_utterance, names) => {
            expected = names
            return transcripts.shift() ?? ''
        },
        line: events => {
            const line = new FakeLine(events)
            lines.push(line)
            return line
        },
    }
    return new WebCallSession(deps)
}

const conversation: WebCallConversation = {
    send: text => {
        if (!accepts) return false
        sent.push(text)
        return true
    },
    stop,
    names: () => ['Scout', 'Linear'],
}

const user = (text: string): Message => ({ role: 'user', parts: [{ type: 'text', text }] })
const answer = (text: string, state = 'done'): Message => ({ role: 'assistant', parts: [{ type: 'text', text, state }] })
const utterance = { blob: new Blob(['x']), format: 'webm', startedAt: Number.MAX_SAFE_INTEGER }
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

async function pickedUp(call: WebCallSession) {
    await call.start(conversation)
    call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.', 'streaming')], true, undefined)
    call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], false, undefined)
    lines[0]!.finishSentence()
}

beforeEach(() => {
    lines = []
    sent = []
    transcripts = []
    micAllowed = true
    accepts = true
    stop.mockClear()
})

describe('a call of the web app', () => {
    it('picks up, says the greeting, then listens', async () => {
        const call = session()
        await call.start(conversation)
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        expect(call.getSnapshot().phase).toBe('ringing')
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here. What', 'streaming')], true, undefined)
        expect(call.getSnapshot()).toMatchObject({ phase: 'speaking', saying: 'Hello, Scout here.' })
        expect(call.getSnapshot().pickedUpAt).not.toBeNull()
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here. What do you need?')], false, undefined)
        lines[0]!.finishSentence()
        expect(call.getSnapshot().phase).toBe('speaking')
        lines[0]!.finishSentence()
        expect(call.getSnapshot().phase).toBe('listening')
    })

    it('says it cannot hear without the microphone', async () => {
        micAllowed = false
        const call = session()
        await call.start(conversation)
        expect(call.getSnapshot().problem).toBe('microphoneBlocked')
        expect(sent).toEqual([])
    })

    it('sends what the caller said once transcribed, and answers it sentence by sentence', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Who answered from the Lyon list?')
        mic.onUtterance(utterance)
        await flush()
        expect(sent.at(-1)).toBe('Who answered from the Lyon list?')
        expect(call.getSnapshot()).toMatchObject({ phase: 'thinking', heard: 'Who answered from the Lyon list?' })
        const asked = user('Who answered from the Lyon list?')
        call.onStream([asked, answer('Two of them did. Atelier Brun', 'streaming')], true, undefined)
        expect(lines[1]!.queue).toEqual(['Two of them did.'])
        call.onStream([asked, answer('Two of them did. Atelier Brun wants a call.')], false, undefined)
        expect(lines[1]!.queue).toEqual(['Two of them did.', 'Atelier Brun wants a call.'])
    })

    it('leaves out a hesitation', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Hmm')
        mic.onUtterance(utterance)
        await flush()
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        expect(call.getSnapshot().phase).toBe('listening')
    })

    it('answers a lone word', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Oui.')
        mic.onUtterance(utterance)
        await flush()
        expect(sent.at(-1)).toBe('Oui.')
        expect(expected).toEqual(['Scout', 'Linear'])
        expect(call.getSnapshot()).toMatchObject({ phase: 'thinking', heard: 'Oui.' })
    })

    it('answers what was said over the greeting once it is over, without stopping it', async () => {
        const call = session()
        await call.start(conversation)
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], true, undefined)
        transcripts.push('Hello, Scout here', 'Can you hear me?')
        mic.onUtterance(utterance)
        mic.onUtterance(utterance)
        await flush()
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], false, undefined)
        lines[0]!.finishSentence()
        expect(sent).toEqual([CALL_PICK_UP_MARKER, 'Can you hear me?'])
        expect(call.getSnapshot()).toMatchObject({ phase: 'thinking', heard: 'Can you hear me?' })
        expect(call.summary().turns).toBe(1)
    })

    it('lets the end of the greeting come back over the first answer, not words of the caller', async () => {
        const call = session()
        await call.start(conversation)
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], true, undefined)
        transcripts.push('Can you hear me?')
        mic.onUtterance(utterance)
        await flush()
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], false, undefined)
        lines[0]!.finishSentence()
        transcripts.push('Hello, Scout here')
        mic.onUtterance({ ...utterance, startedAt: 0 })
        await flush()
        expect(stop).not.toHaveBeenCalled()
        expect(sent).toEqual([CALL_PICK_UP_MARKER, 'Can you hear me?'])
        transcripts.push('No wait, the Paris list')
        mic.onUtterance({ ...utterance, startedAt: 0 })
        await flush()
        expect(stop).toHaveBeenCalledTimes(1)
        expect(sent.at(-1)).toBe('No wait, the Paris list')
    })

    it('forgets what was said over the greeting once the microphone is muted, even still being transcribed', async () => {
        const call = session()
        await call.start(conversation)
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], true, undefined)
        transcripts.push('Can you hear me?', 'Are you there?')
        mic.onUtterance(utterance)
        await flush()
        mic.onUtterance(utterance)
        call.setMuted(true)
        await flush()
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], false, undefined)
        lines[0]!.finishSentence()
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        expect(call.getSnapshot().phase).toBe('listening')
    })

    it('answers a sentence begun over the greeting and ended after it, not the greeting coming back', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Hello, Scout here')
        mic.onUtterance({ ...utterance, startedAt: 0 })
        await flush()
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        expect(call.getSnapshot().phase).toBe('listening')
        transcripts.push('Allô ?')
        mic.onUtterance({ ...utterance, startedAt: 0 })
        await flush()
        expect(sent.at(-1)).toBe('Allô ?')
    })

    it("stops for the caller's words, never for its own voice coming back", async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Who answered from the Lyon list?')
        mic.onUtterance(utterance)
        await flush()
        const asked = user('Who answered from the Lyon list?')
        call.onStream([asked, answer('Two of them did. Atelier Brun wants a call on Thursday. Maison', 'streaming')], true, undefined)
        transcripts.push('Atelier Brun wants a call')
        mic.onUtterance(utterance)
        await flush()
        expect(stop).not.toHaveBeenCalled()
        transcripts.push('No wait, the Paris list')
        mic.onUtterance(utterance)
        await flush()
        expect(stop).toHaveBeenCalledTimes(1)
        expect(lines[1]!.closed).toBe(true)
        expect(sent.at(-1)).toBe('No wait, the Paris list')
    })

    it('sends again a turn the conversation could not take yet, once it is free', async () => {
        const call = session()
        await pickedUp(call)
        accepts = false
        transcripts.push('And the Paris list?')
        mic.onUtterance(utterance)
        await flush()
        expect(sent).toEqual([CALL_PICK_UP_MARKER])
        accepts = true
        call.onStream([user(CALL_PICK_UP_MARKER), answer('Hello, Scout here.')], false, undefined)
        expect(sent.at(-1)).toBe('And the Paris list?')
    })

    it('sends the words that cut it off once its stop has answered, and only once', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Who answered from the Lyon list?')
        mic.onUtterance(utterance)
        await flush()
        const asked = user('Who answered from the Lyon list?')
        const cutOff = [asked, answer('Two of them did. Atelier Brun', 'streaming')]
        call.onStream(cutOff, true, undefined)
        accepts = false
        transcripts.push('No wait, the Paris list')
        mic.onUtterance(utterance)
        await flush()
        expect(stop).toHaveBeenCalledTimes(1)
        call.onStream(cutOff, true, undefined)
        accepts = true
        call.onStream(cutOff, true, undefined)
        expect(sent.at(-1)).toBe('Who answered from the Lyon list?')
        call.onStream(cutOff, false, undefined)
        call.onStream(cutOff, false, undefined)
        expect(sent.filter(text => text === 'No wait, the Paris list')).toHaveLength(1)
    })

    it('hangs up a turn in flight by stopping its run', async () => {
        const call = session()
        await pickedUp(call)
        transcripts.push('Send the French price list')
        mic.onUtterance(utterance)
        await flush()
        call.dispose()
        expect(stop).toHaveBeenCalledTimes(1)
        expect(lines[1]!.closed).toBe(true)
    })
})
