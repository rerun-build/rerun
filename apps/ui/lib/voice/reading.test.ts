// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { followReply, readReply, stopReading } from './reading'
import type { SpeechVoice } from './speech-player'

class FakeAudio {
    static made: FakeAudio[] = []
    src: string
    preload = ''
    currentTime = 0
    duration = 1
    onplaying: (() => void) | null = null
    onended: (() => void) | null = null
    onerror: (() => void) | null = null
    ontimeupdate: (() => void) | null = null
    paused = true

    constructor(src: string) {
        this.src = src
        FakeAudio.made.push(this)
    }

    play() {
        this.paused = false
        queueMicrotask(() => this.onplaying?.())
        return Promise.resolve()
    }

    pause() {
        this.paused = true
    }

    removeAttribute() {
        this.src = ''
    }

    end() {
        this.onended?.()
    }
}

const spoken: string[] = []
const hub: SpeechVoice = { voice: { id: 'en-hope', name: 'Hope', style: 'calmClear', elevenLabsId: 'x' }, lang: 'en', reason: 'read' }
const sentenceOf = (audio: FakeAudio) => new URL(audio.src, 'http://hub').searchParams.get('text')
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
    FakeAudio.made = []
    spoken.length = 0
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('AudioContext', undefined)
    vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
            onend: (() => void) | null = null
            onerror: (() => void) | null = null
            onboundary: (() => void) | null = null
            lang = ''
            constructor(readonly text: string) {}
        }
    )
    vi.stubGlobal('speechSynthesis', {
        speak: (utterance: { text: string; onend: (() => void) | null }) => {
            spoken.push(utterance.text)
            queueMicrotask(() => utterance.onend?.())
        },
        cancel: () => {},
    })
})

afterEach(() => {
    stopReading()
    vi.unstubAllGlobals()
})

const reply = (text: string, state: 'streaming' | 'done' = 'done') => ({ id: 'm1', role: 'assistant', parts: [{ type: 'text', text, state }] })

describe('reading a reply out loud', () => {
    it("says its sentences one after the other in the hub's voice, a few asked for ahead", async () => {
        readReply(reply('Two of them did. Atelier Brun wants a call. Maison Vidal asked for the list. Nothing else came in.'), hub)
        expect(FakeAudio.made.map(sentenceOf)).toEqual(['Two of them did.', 'Atelier Brun wants a call.', 'Maison Vidal asked for the list.'])
        expect(FakeAudio.made[0]!.src).toContain('src=read')
        FakeAudio.made[0]!.end()
        expect(FakeAudio.made.map(sentenceOf)).toContain('Nothing else came in.')
    })

    it('reads a streaming reply a sentence at a time, the rest once it is done', () => {
        followReply(reply('First sentence here. Second one', 'streaming'), false, hub)
        expect(FakeAudio.made.map(sentenceOf)).toEqual(['First sentence here.'])
        followReply(reply('First sentence here. Second one is whole.'), true, hub)
        FakeAudio.made[0]!.end()
        expect(FakeAudio.made.map(sentenceOf)).toContain('Second one is whole.')
    })

    it('never starts on a reply already over', () => {
        followReply(reply('Old news.'), true, hub)
        expect(FakeAudio.made).toEqual([])
    })

    it("speaks with the browser's voice on a hub that has none", async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(null, { status: 501 }))
        )
        readReply(reply('The hub cannot say this. Nor this.'), hub)
        FakeAudio.made[0]!.onerror?.()
        await tick()
        await tick()
        expect(spoken[0]).toBe('The hub cannot say this.')
        expect(spoken).toContain('Nor this.')
    })

    it("speaks with the browser's voice in a language the hub has no voice for", async () => {
        readReply(reply('שלום לכולם.'), { ...hub, voice: null, lang: 'he' })
        expect(FakeAudio.made).toEqual([])
        expect(spoken).toEqual(['שלום לכולם.'])
    })
})
