// How a voice sounds, shown under its name: one whole label each, never two words put together.
type CallVoiceStyle = 'warmFriendly' | 'warmSoft' | 'warmDeep' | 'calmSoft' | 'calmClear' | 'calmDeep' | 'brightCheerful' | 'youngLively' | 'relaxedNatural' | 'clearProfessional' | 'confidentClear' | 'livelyExpressive'

export type CallVoice = { id: string; name: string; style: CallVoiceStyle; elevenLabsId: string }

export const PHONE_VOICE_ID = 'phone'

// The voices a call speaks in, by the language of the app: six native voices of the ElevenLabs library
// each, the first one the default. A phone keeps the `id` it picked, so an `id` never changes nor goes
// away. The phone's own voice is always there besides them, and is the only one for a language the fast
// ElevenLabs model does not speak (Hebrew, Serbian, Macedonian). The hub only ever reads a voice out of
// this list: a caller names an `id`, never an ElevenLabs voice.
export const CALL_VOICES: Record<string, readonly CallVoice[]> = {
    en: [
        { id: 'en-hope', name: 'Hope', style: 'calmClear', elevenLabsId: 'OYTbf65OHHFELVut7v2H' },
        { id: 'en-mark', name: 'Mark', style: 'relaxedNatural', elevenLabsId: 'UgBBYS2sOqTuMpoF3BR0' },
        { id: 'en-lauren', name: 'Lauren', style: 'warmSoft', elevenLabsId: 'DODLEQrClDo8wCz460ld' },
        { id: 'en-brian', name: 'Brian', style: 'calmDeep', elevenLabsId: 'Gubgw9l4dtIoQA9YZHgx' },
        { id: 'en-elise', name: 'Elise', style: 'warmFriendly', elevenLabsId: 'EST9Ui6982FZPSi7gCHi' },
        { id: 'en-jack', name: 'Jack', style: 'livelyExpressive', elevenLabsId: '7EzWGsX10sAS4c9m9cPf' },
    ],
    fr: [
        { id: 'fr-lucie', name: 'Lucie', style: 'warmSoft', elevenLabsId: 'YxrwjAKoUKULGd0g8K9Y' },
        { id: 'fr-maxime', name: 'Maxime', style: 'youngLively', elevenLabsId: '5Qfm4RqcAer0xoyWtoHC' },
        { id: 'fr-jade', name: 'Jade', style: 'clearProfessional', elevenLabsId: '3C1zYzXNXNzrB66ON8rj' },
        { id: 'fr-marcel', name: 'Marcel', style: 'warmFriendly', elevenLabsId: 'kENkNtk0xyzG09WW40xE' },
        { id: 'fr-emilie', name: 'Emilie', style: 'relaxedNatural', elevenLabsId: 'd3AXX0BlgJHYFCuH9X88' },
        { id: 'fr-nova', name: 'Nova', style: 'calmDeep', elevenLabsId: 'BVBq6HVJVdnwOMJOqvy9' },
    ],
    es: [
        { id: 'es-cristina', name: 'Cristina', style: 'warmSoft', elevenLabsId: 'CaJslL1xziwefCeTNzHv' },
        { id: 'es-antonio', name: 'Antonio', style: 'confidentClear', elevenLabsId: 'htFfPSZGJwjBv1CL0aMD' },
        { id: 'es-sofia', name: 'Sofia', style: 'relaxedNatural', elevenLabsId: 'eZxqQzb5CuYo3Kl6EXfZ' },
        { id: 'es-mauricio', name: 'Mauricio', style: 'calmSoft', elevenLabsId: '94zOad0g7T7K4oa7zhDq' },
        { id: 'es-norah', name: 'Norah', style: 'warmFriendly', elevenLabsId: 'kcQkGnn0HAT2JRDQ4Ljp' },
        { id: 'es-dani', name: 'Dani', style: 'livelyExpressive', elevenLabsId: 'CdAqYBLnsNjmTqYgD5Ha' },
    ],
    pt: [
        { id: 'pt-roberta', name: 'Roberta', style: 'confidentClear', elevenLabsId: 'RGymW84CSmfVugnA5tvA' },
        { id: 'pt-davi', name: 'Davi', style: 'warmFriendly', elevenLabsId: '5p9IbzcK4R8rN1fpGdMF' },
        { id: 'pt-raquel', name: 'Raquel', style: 'youngLively', elevenLabsId: 'GDzHdQOi6jjf8zaXhCYD' },
        { id: 'pt-will', name: 'Will', style: 'warmDeep', elevenLabsId: '6TTixGON25Rq6y6JrW7V' },
        { id: 'pt-fernanda', name: 'Fernanda', style: 'clearProfessional', elevenLabsId: '7iqXtOF3wl3pomwXFY7G' },
        { id: 'pt-thiago', name: 'Thiago', style: 'relaxedNatural', elevenLabsId: 'th5FCJmMnbjdtjRCPt3A' },
    ],
    de: [
        { id: 'de-susi', name: 'Susi', style: 'confidentClear', elevenLabsId: 'v3V1d2rk6528UrLKRuy8' },
        { id: 'de-ben', name: 'Ben', style: 'relaxedNatural', elevenLabsId: 'aTTiK3YzK3dXETpuDE2h' },
        { id: 'de-laura', name: 'Laura', style: 'clearProfessional', elevenLabsId: 'zKHQdbB8oaQ7roNTiDTK' },
        { id: 'de-marc', name: 'Marc', style: 'confidentClear', elevenLabsId: 'gGjaVIGkCSfKUIBYtNT2' },
        { id: 'de-emily', name: 'Emily', style: 'relaxedNatural', elevenLabsId: 'I592VybgtSQDGgm2P1db' },
        { id: 'de-christian', name: 'Christian', style: 'warmSoft', elevenLabsId: 'z1EhmmPwF0ENGYE8dBE6' },
    ],
    tr: [
        { id: 'tr-gokce', name: 'Gökçe', style: 'brightCheerful', elevenLabsId: 'oPC5I9GKjMReiaM29gjY' },
        { id: 'tr-yunus', name: 'Yunus', style: 'confidentClear', elevenLabsId: 'Q5n6GDIjpN0pLOlycRFT' },
        { id: 'tr-elif', name: 'Elif', style: 'calmClear', elevenLabsId: '4XsbOSxQHw4NUVaEeo2o' },
        { id: 'tr-hasan', name: 'Hasan', style: 'warmFriendly', elevenLabsId: 'tILIOdKERNNbBHVEXk7I' },
        { id: 'tr-bade', name: 'Bade', style: 'warmFriendly', elevenLabsId: 'yLicw52DLpAN2Snhr13z' },
        { id: 'tr-deniz', name: 'Deniz', style: 'calmDeep', elevenLabsId: 'UpM1SC0tOQ73AkE88QP4' },
    ],
    ar: [
        { id: 'ar-salma', name: 'Salma', style: 'warmFriendly', elevenLabsId: 'a1KZUXKFVFDOb33I1uqr' },
        { id: 'ar-masry', name: 'Masry', style: 'confidentClear', elevenLabsId: 'LXrTqFIgiubkrMkwvOUr' },
        { id: 'ar-sara', name: 'Sara', style: 'livelyExpressive', elevenLabsId: 'JIAxGmc1VaVSBIoJ66Ck' },
        { id: 'ar-fahad', name: 'Fahad', style: 'clearProfessional', elevenLabsId: 'YCN2uLvOoKxKJtRmeub3' },
        { id: 'ar-suhair', name: 'Suhair', style: 'clearProfessional', elevenLabsId: 'ML7jGRDg4E9hIl5qEm1Z' },
        { id: 'ar-faseeh', name: 'Faseeh', style: 'calmClear', elevenLabsId: 'p465ehWtOOchVbu0heUh' },
    ],
    zh: [
        { id: 'zh-xiaoxi', name: 'Xiaoxi', style: 'youngLively', elevenLabsId: '9DMBSOAnMDPiFAsz1ZGK' },
        { id: 'zh-xinghe', name: 'Xinghe', style: 'warmDeep', elevenLabsId: 'lt7GBaCoAHWbT7JSZ5Xs' },
        { id: 'zh-bobo', name: 'Bobo', style: 'warmFriendly', elevenLabsId: 's2LjOZIlsH2Yu4p6MtAK' },
        { id: 'zh-lin', name: 'Lin', style: 'warmFriendly', elevenLabsId: 'UFDAUkGzdLAEJlINT3Fx' },
        { id: 'zh-yating', name: 'Yating', style: 'relaxedNatural', elevenLabsId: '5eoK8NqMBsMdqUmImHNs' },
        { id: 'zh-julian', name: 'Julian', style: 'calmDeep', elevenLabsId: 'j2FxFb20sd3xlm2pRaM5' },
    ],
    'zh-TW': [
        { id: 'zh-tw-yui', name: 'Yui', style: 'calmSoft', elevenLabsId: 'kGjJqO6wdwRN9iJsoeIC' },
        { id: 'zh-tw-yu', name: 'Yu', style: 'youngLively', elevenLabsId: 'fQj4gJSexpu8RDE2Ii5m' },
        { id: 'zh-tw-katie', name: 'Katie', style: 'warmFriendly', elevenLabsId: '2Ez8rB0zMaOCQPxh6sZj' },
        { id: 'zh-tw-evan', name: 'Evan', style: 'calmSoft', elevenLabsId: 'kbrsaic1zriFXx1pgRYN' },
        { id: 'zh-tw-lucy', name: 'Lucy', style: 'brightCheerful', elevenLabsId: 'r4thHOi5MAZw256OxDPJ' },
        { id: 'zh-tw-john', name: 'John', style: 'calmDeep', elevenLabsId: 'w0tXN7GAJctiFipFow3L' },
    ],
    he: [],
    ko: [
        { id: 'ko-han', name: 'Han', style: 'relaxedNatural', elevenLabsId: '8jHHF8rMqMlg8if2mOUe' },
        { id: 'ko-yohan', name: 'Yohan', style: 'calmClear', elevenLabsId: '4JJwo477JUAx3HV0T7n7' },
        { id: 'ko-ajin', name: 'Ajin', style: 'brightCheerful', elevenLabsId: 'XfOUWwmaVeeoarsTYigF' },
        { id: 'ko-taek', name: 'Taek', style: 'livelyExpressive', elevenLabsId: 'rCm09Tf1yMYbOyCRLDyB' },
        { id: 'ko-rosa', name: 'Rosa', style: 'calmClear', elevenLabsId: 'sf8Bpb1IU97NI9BHSMRf' },
        { id: 'ko-theo', name: 'Theo', style: 'warmSoft', elevenLabsId: 'CxErO97xpQgQXYmapDKX' },
    ],
    ro: [
        { id: 'ro-mirela', name: 'Mirela', style: 'clearProfessional', elevenLabsId: 'neZC2DQ42NvDV1SyoMxN' },
        { id: 'ro-robert', name: 'Robert', style: 'calmClear', elevenLabsId: 'b4bnZ9y3ZRH0myLzE2B5' },
        { id: 'ro-anca', name: 'Anca', style: 'warmSoft', elevenLabsId: 'GRHbHyXbUO8nF4YexVTa' },
        { id: 'ro-riko', name: 'Riko', style: 'warmFriendly', elevenLabsId: 'sSwv2upGfSkOv4UZzNq0' },
        { id: 'ro-ana', name: 'Ana', style: 'warmFriendly', elevenLabsId: 'urzoE6aZYmSRdFQ6215h' },
        { id: 'ro-alex', name: 'Alex', style: 'calmDeep', elevenLabsId: 'xHIzJ4zBhlGcvJscsdON' },
    ],
    uk: [
        { id: 'uk-solomiya', name: 'Solomiya', style: 'confidentClear', elevenLabsId: 'yMBZR4SLoc24wOJLWAB2' },
        { id: 'uk-artem', name: 'Artem', style: 'warmDeep', elevenLabsId: 'h9NSQvWZaC4NFusYsxT9' },
        { id: 'uk-yaryna', name: 'Yaryna', style: 'relaxedNatural', elevenLabsId: 'JOQst3wrnXwBfeTEW2ts' },
        { id: 'uk-rostyslav', name: 'Rostyslav', style: 'relaxedNatural', elevenLabsId: 'DzIJqawfETuCQYOtJWn6' },
        { id: 'uk-tetiana', name: 'Tetiana', style: 'calmClear', elevenLabsId: 'CehF7WNVJBBFzuiecmg4' },
        { id: 'uk-roman', name: 'Roman', style: 'calmDeep', elevenLabsId: 'YNU4vLsch5CerDqxgcFS' },
    ],
    nl: [
        { id: 'nl-emma', name: 'Emma', style: 'calmClear', elevenLabsId: 'OlBRrVAItyi00MuGMbna' },
        { id: 'nl-marceles', name: 'Marcèles', style: 'relaxedNatural', elevenLabsId: 'fzC7H9Y1bPn3gzVLtghe' },
        { id: 'nl-marleen', name: 'Marleen', style: 'clearProfessional', elevenLabsId: 'KhYneopLIEaUSIqd0XIG' },
        { id: 'nl-berend', name: 'Berend', style: 'calmDeep', elevenLabsId: 'pb6qe8wKy786fK6M05tq' },
        { id: 'nl-lotte', name: 'Lotte', style: 'brightCheerful', elevenLabsId: '8B6lPskx1bcErhNkFdqo' },
        { id: 'nl-thomas', name: 'Thomas', style: 'warmFriendly', elevenLabsId: 'tvFp0BgJPrEXGoDhDIA4' },
    ],
    vi: [
        { id: 'vi-huyen', name: 'Huyen', style: 'calmClear', elevenLabsId: 'foH7s9fX31wFFH2yqrFa' },
        { id: 'vi-trung', name: 'Trung', style: 'confidentClear', elevenLabsId: 'ueSxRO0nLF1bj93J2hVt' },
        { id: 'vi-lily', name: 'Lily', style: 'warmFriendly', elevenLabsId: 'WFDoCi084FlAxSbpBEfC' },
        { id: 'vi-sang', name: 'Sang', style: 'warmFriendly', elevenLabsId: 'HHDwc0HT9ofFuD9X5svc' },
        { id: 'vi-ngoc', name: 'Ngoc', style: 'confidentClear', elevenLabsId: 'Na15FlRRkMEDtEW4nVVP' },
        { id: 'vi-quan', name: 'Quan', style: 'calmDeep', elevenLabsId: '9Hdj1kO9xMZMRloyKLF0' },
    ],
    ja: [
        { id: 'ja-kaori', name: 'Kaori', style: 'warmFriendly', elevenLabsId: 'G3EZ8O36A0x9lmeOtr0f' },
        { id: 'ja-asahi', name: 'Asahi', style: 'calmClear', elevenLabsId: 'GKDaBI8TKSBJVhsCLD6n' },
        { id: 'ja-koryu', name: 'Koryu', style: 'calmClear', elevenLabsId: '6KjeF79VZF00h2NU8wKp' },
        { id: 'ja-akira', name: 'Akira', style: 'brightCheerful', elevenLabsId: 'CtUbzbpXB2NakSL8sYID' },
        { id: 'ja-haru', name: 'Haru', style: 'brightCheerful', elevenLabsId: 'a0MsDWokG5Xsuji8g8er' },
        { id: 'ja-riku', name: 'Riku', style: 'calmDeep', elevenLabsId: 'KJje3wzepLiSIQjVGCB6' },
    ],
    it: [
        { id: 'it-ginevra', name: 'Ginevra', style: 'brightCheerful', elevenLabsId: 'QITiGyM4owEZrBEf0QV8' },
        { id: 'it-marco', name: 'Marco', style: 'warmFriendly', elevenLabsId: 'GcAgjAjkhWsmUd4GlPiv' },
        { id: 'it-rossana', name: 'Rossana', style: 'warmFriendly', elevenLabsId: 'MuTiG4dbrEGYEy3XP4iP' },
        { id: 'it-lorenzo', name: 'Lorenzo', style: 'youngLively', elevenLabsId: 'DTGwzA4YLrWB1FAT6Uas' },
        { id: 'it-beatrice', name: 'Beatrice', style: 'clearProfessional', elevenLabsId: 'UnOINkXZ3yK4vVg3Iayj' },
        { id: 'it-felice', name: 'Felice', style: 'livelyExpressive', elevenLabsId: 'YWXroL1TL4NDznxN5Cy4' },
    ],
    ru: [
        { id: 'ru-elena', name: 'Elena', style: 'relaxedNatural', elevenLabsId: '0ArNnoIAWKlT4WweaVMY' },
        { id: 'ru-maxim', name: 'Maxim', style: 'relaxedNatural', elevenLabsId: '6YjFofyVXU1ASguf2hTJ' },
        { id: 'ru-alisa', name: 'Alisa', style: 'warmFriendly', elevenLabsId: 't6lBrEl93uCiLR1Lgm8v' },
        { id: 'ru-artem', name: 'Artem', style: 'calmDeep', elevenLabsId: 'rQOBu7YxCDxGiFdTm28w' },
        { id: 'ru-nataly', name: 'Nataly', style: 'warmSoft', elevenLabsId: 'NhY0kyTmsKuEpHvDMngm' },
        { id: 'ru-alex', name: 'Alex', style: 'youngLively', elevenLabsId: 'Yf6R00zzz1FcqeJZWZgy' },
    ],
    bg: [
        { id: 'bg-alice', name: 'Alice', style: 'warmFriendly', elevenLabsId: 'nFDHiiq6cKsBvCnDGw4z' },
        { id: 'bg-kosta', name: 'Kosta', style: 'relaxedNatural', elevenLabsId: 'gdk0ZsvfAOobfbTtnx6p' },
        { id: 'bg-zori', name: 'Zori', style: 'calmSoft', elevenLabsId: 'Q7y69QlBd8K0CLYUdS1m' },
        { id: 'bg-angel', name: 'Angel', style: 'warmFriendly', elevenLabsId: 'fTHgIWrzqf9w6dlUYUmH' },
        { id: 'bg-milena', name: 'Milena', style: 'clearProfessional', elevenLabsId: 'M1ydWt7KnBCiuv4CnEDC' },
        { id: 'bg-plamen', name: 'Plamen', style: 'calmDeep', elevenLabsId: 'jgyLmTkhY8UmxDeAIimV' },
    ],
    cs: [
        { id: 'cs-iveta', name: 'Iveta', style: 'clearProfessional', elevenLabsId: 'cdsC8hRgAbUgqS3LpRh7' },
        { id: 'cs-adam', name: 'Adam', style: 'warmSoft', elevenLabsId: 'uYFJyGaibp4N2VwYQshk' },
        { id: 'cs-andrejka', name: 'Andrejka', style: 'relaxedNatural', elevenLabsId: 'cgGE92SRuOxx5NVajOvx' },
        { id: 'cs-josef', name: 'Josef', style: 'warmFriendly', elevenLabsId: 'RxVyXZsJK1kay0fTKgd2' },
        { id: 'cs-kristyna', name: 'Kristýna', style: 'warmFriendly', elevenLabsId: 'ddTFUOkzYhNsqPMyUMfA' },
        { id: 'cs-david', name: 'David', style: 'calmDeep', elevenLabsId: '9MOV4DdePffpM2yTnNzR' },
    ],
    pl: [
        { id: 'pl-julia', name: 'Julia', style: 'warmFriendly', elevenLabsId: '3U1eLgixPqHuRDH10Wyb' },
        { id: 'pl-ryszard', name: 'Ryszard', style: 'confidentClear', elevenLabsId: 'jJYvw04W4nFnH9II4y4C' },
        { id: 'pl-kinga', name: 'Kinga', style: 'livelyExpressive', elevenLabsId: 'hq1SDzCP9HutY7Ea9PAW' },
        { id: 'pl-marek', name: 'Marek', style: 'calmDeep', elevenLabsId: 'Tq9w09mAjuFKRAZRcBR5' },
        { id: 'pl-aleksandra', name: 'Aleksandra', style: 'clearProfessional', elevenLabsId: 'NOWYzprzTwfZQqU76pBX' },
        { id: 'pl-kamil', name: 'Kamil', style: 'youngLively', elevenLabsId: 'mr1ubFaLs5xVrh1EqWtc' },
    ],
    id: [
        { id: 'id-velora', name: 'Velora', style: 'warmFriendly', elevenLabsId: 'TrU3igk19A4aIUi2GAA2' },
        { id: 'id-rafandra', name: 'Rafandra', style: 'youngLively', elevenLabsId: 'QyA8e1kNBFg3cIlYmwLn' },
        { id: 'id-dian', name: 'Dian', style: 'calmSoft', elevenLabsId: 'pe7B9ARmuoCFCQQV4uGa' },
        { id: 'id-ongky', name: 'Ongky', style: 'calmDeep', elevenLabsId: '5YVVTVlHuEcIu0JBLbEF' },
        { id: 'id-zivana', name: 'Zivana', style: 'brightCheerful', elevenLabsId: 'lbE9PVctW58gichtBi7E' },
        { id: 'id-adam', name: 'Adam', style: 'relaxedNatural', elevenLabsId: 'rvDCLNuPZ0Feu5abI1GR' },
    ],
    ms: [
        { id: 'ms-athira', name: 'Athira', style: 'warmFriendly', elevenLabsId: 'BeIxObt4dYBRJLYoe1hU' },
        { id: 'ms-johari', name: 'Johari', style: 'warmFriendly', elevenLabsId: 'lvNyQwaZPcGFiNUWWiVa' },
        { id: 'ms-shazrina', name: 'Shazrina', style: 'calmSoft', elevenLabsId: '15Y62ZlO8it2f5wduybx' },
        { id: 'ms-zain', name: 'Zain', style: 'warmDeep', elevenLabsId: 'SrWU271vZiNf2mrBhzL5' },
        { id: 'ms-nurin', name: 'Nurin', style: 'brightCheerful', elevenLabsId: 'INmScOFtmeMGA4p0XRr1' },
        { id: 'ms-shahrul', name: 'Shahrul', style: 'calmClear', elevenLabsId: 'G3mZ5fAxCu3ThFPWdD3D' },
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
