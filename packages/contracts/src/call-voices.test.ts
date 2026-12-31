import { describe, expect, it } from 'vitest'
import { CALL_VOICES, callVoiceById, callVoiceFor, callVoicesFor, PHONE_VOICE_ID } from './call-voices.js'

// The voices the first builds with calls offered, the default of their language first: a phone holds the
// one it picked by its id.
const FIRST_VOICES = [
    ['en', 'en-hope', 'en-mark'],
    ['fr', 'fr-lucie', 'fr-maxime'],
    ['es', 'es-cristina', 'es-antonio'],
    ['pt', 'pt-roberta', 'pt-davi'],
    ['de', 'de-susi', 'de-ben'],
    ['tr', 'tr-gokce', 'tr-yunus'],
    ['ar', 'ar-salma', 'ar-masry'],
    ['zh', 'zh-xiaoxi', 'zh-xinghe'],
    ['zh-TW', 'zh-tw-yui', 'zh-tw-yu'],
    ['ko', 'ko-han', 'ko-yohan'],
    ['ro', 'ro-mirela', 'ro-robert'],
    ['uk', 'uk-solomiya', 'uk-artem'],
    ['nl', 'nl-emma', 'nl-marceles'],
    ['vi', 'vi-huyen', 'vi-trung'],
    ['ja', 'ja-kaori', 'ja-asahi'],
    ['it', 'it-ginevra', 'it-marco'],
] as const

describe('the voices of a call', () => {
    it.each(FIRST_VOICES)('still opens %s on %s and still holds %s', (locale, first, second) => {
        expect(callVoiceFor(locale, null)?.id).toBe(first)
        expect(callVoiceFor(locale, second)?.id).toBe(second)
    })

    it('names a voice once, after its language', () => {
        const voices = Object.entries(CALL_VOICES).flatMap(([locale, list]) => list.map(voice => ({ locale, ...voice })))
        expect(new Set(voices.map(voice => voice.id)).size).toBe(voices.length)
        expect(new Set(voices.map(voice => voice.elevenLabsId)).size).toBe(voices.length)
        expect(voices.filter(voice => !voice.id.startsWith(`${voice.locale.toLowerCase()}-`))).toEqual([])
        for (const [locale, list] of Object.entries(CALL_VOICES)) expect(new Set(list.map(voice => voice.name)).size, locale).toBe(list.length)
    })

    it.each(['ru', 'bg', 'cs', 'pl', 'id', 'ms'])('speaks %s', locale => {
        expect(callVoicesFor(locale)).toHaveLength(6)
    })

    it.each(['he', 'sr', 'mk'])('leaves %s to the phone', locale => {
        expect(callVoicesFor(locale)).toEqual([])
        expect(callVoiceFor(locale, null)).toBeNull()
    })

    it('reads a region in the voices of its language, Taiwan in its own', () => {
        expect(callVoicesFor('pl-PL')).toBe(callVoicesFor('pl'))
        expect(callVoicesFor('zh-TW')).not.toBe(callVoicesFor('zh'))
    })

    it('goes back to the default for a voice of another language, and keeps the phone’s own', () => {
        expect(callVoiceFor('pl', 'fr-lucie')?.id).toBe(callVoicesFor('pl')[0]!.id)
        expect(callVoiceFor('pl', PHONE_VOICE_ID)).toBeNull()
        expect(callVoiceById('pl-nobody')).toBeNull()
    })
})
