// The voices a call speaks in, by the language of the app: two native voices of the ElevenLabs library
// each, the first one the default. The phone's own voice is always there besides them, and is the only
// one for a language the fast ElevenLabs model does not speak (Hebrew). The hub only ever reads a
// voice out of this list: a caller names an `id`, never an ElevenLabs voice.
export type CallVoice = { id: string; name: string; elevenLabsId: string }

export const PHONE_VOICE_ID = 'phone'

export const CALL_VOICES: Record<string, readonly CallVoice[]> = {
    en: [
        { id: 'en-hope', name: 'Hope', elevenLabsId: 'OYTbf65OHHFELVut7v2H' },
        { id: 'en-mark', name: 'Mark', elevenLabsId: 'UgBBYS2sOqTuMpoF3BR0' },
    ],
    fr: [
        { id: 'fr-lucie', name: 'Lucie', elevenLabsId: 'YxrwjAKoUKULGd0g8K9Y' },
        { id: 'fr-maxime', name: 'Maxime', elevenLabsId: '5Qfm4RqcAer0xoyWtoHC' },
    ],
    es: [
        { id: 'es-cristina', name: 'Cristina', elevenLabsId: 'CaJslL1xziwefCeTNzHv' },
        { id: 'es-antonio', name: 'Antonio', elevenLabsId: 'htFfPSZGJwjBv1CL0aMD' },
    ],
    pt: [
        { id: 'pt-roberta', name: 'Roberta', elevenLabsId: 'RGymW84CSmfVugnA5tvA' },
        { id: 'pt-davi', name: 'Davi', elevenLabsId: '5p9IbzcK4R8rN1fpGdMF' },
    ],
    de: [
        { id: 'de-susi', name: 'Susi', elevenLabsId: 'v3V1d2rk6528UrLKRuy8' },
        { id: 'de-ben', name: 'Ben', elevenLabsId: 'aTTiK3YzK3dXETpuDE2h' },
    ],
    tr: [
        { id: 'tr-gokce', name: 'Gökçe', elevenLabsId: 'oPC5I9GKjMReiaM29gjY' },
        { id: 'tr-yunus', name: 'Yunus', elevenLabsId: 'Q5n6GDIjpN0pLOlycRFT' },
    ],
    ar: [
        { id: 'ar-salma', name: 'Salma', elevenLabsId: 'a1KZUXKFVFDOb33I1uqr' },
        { id: 'ar-masry', name: 'Masry', elevenLabsId: 'LXrTqFIgiubkrMkwvOUr' },
    ],
    zh: [
        { id: 'zh-xiaoxi', name: 'Xiaoxi', elevenLabsId: '9DMBSOAnMDPiFAsz1ZGK' },
        { id: 'zh-xinghe', name: 'Xinghe', elevenLabsId: 'lt7GBaCoAHWbT7JSZ5Xs' },
    ],
    'zh-TW': [
        { id: 'zh-tw-yui', name: 'Yui', elevenLabsId: 'kGjJqO6wdwRN9iJsoeIC' },
        { id: 'zh-tw-yu', name: 'Yu', elevenLabsId: 'fQj4gJSexpu8RDE2Ii5m' },
    ],
    he: [],
    ko: [
        { id: 'ko-han', name: 'Han', elevenLabsId: '8jHHF8rMqMlg8if2mOUe' },
        { id: 'ko-yohan', name: 'Yohan', elevenLabsId: '4JJwo477JUAx3HV0T7n7' },
    ],
    ro: [
        { id: 'ro-mirela', name: 'Mirela', elevenLabsId: 'neZC2DQ42NvDV1SyoMxN' },
        { id: 'ro-robert', name: 'Robert', elevenLabsId: 'b4bnZ9y3ZRH0myLzE2B5' },
    ],
    uk: [
        { id: 'uk-solomiya', name: 'Solomiya', elevenLabsId: 'yMBZR4SLoc24wOJLWAB2' },
        { id: 'uk-artem', name: 'Artem', elevenLabsId: 'h9NSQvWZaC4NFusYsxT9' },
    ],
    nl: [
        { id: 'nl-emma', name: 'Emma', elevenLabsId: 'OlBRrVAItyi00MuGMbna' },
        { id: 'nl-marceles', name: 'Marcèles', elevenLabsId: 'fzC7H9Y1bPn3gzVLtghe' },
    ],
    vi: [
        { id: 'vi-huyen', name: 'Huyen', elevenLabsId: 'foH7s9fX31wFFH2yqrFa' },
        { id: 'vi-trung', name: 'Trung', elevenLabsId: 'ueSxRO0nLF1bj93J2hVt' },
    ],
    ja: [
        { id: 'ja-kaori', name: 'Kaori', elevenLabsId: 'G3EZ8O36A0x9lmeOtr0f' },
        { id: 'ja-asahi', name: 'Asahi', elevenLabsId: 'GKDaBI8TKSBJVhsCLD6n' },
    ],
    it: [
        { id: 'it-ginevra', name: 'Ginevra', elevenLabsId: 'QITiGyM4owEZrBEf0QV8' },
        { id: 'it-marco', name: 'Marco', elevenLabsId: 'GcAgjAjkhWsmUd4GlPiv' },
    ],
}

export function callVoicesFor(locale: string): readonly CallVoice[] {
    return CALL_VOICES[locale] ?? CALL_VOICES[locale.split('-')[0]!] ?? []
}

// What the caller picked in the settings, if it still speaks this language; else the language's first.
export function callVoiceFor(locale: string, picked: string | null | undefined): CallVoice | null {
    const voices = callVoicesFor(locale)
    if (picked === PHONE_VOICE_ID) return null
    return voices.find(voice => voice.id === picked) ?? voices[0] ?? null
}

export function callVoiceById(id: string): CallVoice | null {
    for (const voices of Object.values(CALL_VOICES)) for (const voice of voices) if (voice.id === id) return voice
    return null
}

// The ISO 639-1 code ElevenLabs reads a sentence in: Traditional Chinese is still `zh` to it.
export function callSpeechLanguage(locale: string): string {
    return locale.split('-')[0]!.toLowerCase()
}
