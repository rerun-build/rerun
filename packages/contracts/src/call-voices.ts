export type CallVoice = { id: string; name: string; elevenLabsId: string }

export const PHONE_VOICE_ID = 'phone'

// The voices a call speaks in, by the language of the app: six native voices of the ElevenLabs library
// each, the first one the default. A phone keeps the `id` it picked, so an `id` never changes nor goes
// away. The phone's own voice is always there besides them, and is the only one for a language the fast
// ElevenLabs model does not speak (Hebrew, Serbian, Macedonian). The hub only ever reads a voice out of
// this list: a caller names an `id`, never an ElevenLabs voice.
export const CALL_VOICES: Record<string, readonly CallVoice[]> = {
    en: [
        { id: 'en-hope', name: 'Hope', elevenLabsId: 'OYTbf65OHHFELVut7v2H' },
        { id: 'en-mark', name: 'Mark', elevenLabsId: 'UgBBYS2sOqTuMpoF3BR0' },
        { id: 'en-lauren', name: 'Lauren', elevenLabsId: 'DODLEQrClDo8wCz460ld' },
        { id: 'en-brian', name: 'Brian', elevenLabsId: 'Gubgw9l4dtIoQA9YZHgx' },
        { id: 'en-elise', name: 'Elise', elevenLabsId: 'EST9Ui6982FZPSi7gCHi' },
        { id: 'en-jack', name: 'Jack', elevenLabsId: '7EzWGsX10sAS4c9m9cPf' },
    ],
    fr: [
        { id: 'fr-lucie', name: 'Lucie', elevenLabsId: 'YxrwjAKoUKULGd0g8K9Y' },
        { id: 'fr-maxime', name: 'Maxime', elevenLabsId: '5Qfm4RqcAer0xoyWtoHC' },
        { id: 'fr-jade', name: 'Jade', elevenLabsId: '3C1zYzXNXNzrB66ON8rj' },
        { id: 'fr-marcel', name: 'Marcel', elevenLabsId: 'kENkNtk0xyzG09WW40xE' },
        { id: 'fr-emilie', name: 'Emilie', elevenLabsId: 'd3AXX0BlgJHYFCuH9X88' },
        { id: 'fr-nova', name: 'Nova', elevenLabsId: 'BVBq6HVJVdnwOMJOqvy9' },
    ],
    es: [
        { id: 'es-cristina', name: 'Cristina', elevenLabsId: 'CaJslL1xziwefCeTNzHv' },
        { id: 'es-antonio', name: 'Antonio', elevenLabsId: 'htFfPSZGJwjBv1CL0aMD' },
        { id: 'es-sofia', name: 'Sofia', elevenLabsId: 'eZxqQzb5CuYo3Kl6EXfZ' },
        { id: 'es-mauricio', name: 'Mauricio', elevenLabsId: '94zOad0g7T7K4oa7zhDq' },
        { id: 'es-norah', name: 'Norah', elevenLabsId: 'kcQkGnn0HAT2JRDQ4Ljp' },
        { id: 'es-dani', name: 'Dani', elevenLabsId: 'CdAqYBLnsNjmTqYgD5Ha' },
    ],
    pt: [
        { id: 'pt-roberta', name: 'Roberta', elevenLabsId: 'RGymW84CSmfVugnA5tvA' },
        { id: 'pt-davi', name: 'Davi', elevenLabsId: '5p9IbzcK4R8rN1fpGdMF' },
        { id: 'pt-raquel', name: 'Raquel', elevenLabsId: 'GDzHdQOi6jjf8zaXhCYD' },
        { id: 'pt-will', name: 'Will', elevenLabsId: '6TTixGON25Rq6y6JrW7V' },
        { id: 'pt-fernanda', name: 'Fernanda', elevenLabsId: '7iqXtOF3wl3pomwXFY7G' },
        { id: 'pt-thiago', name: 'Thiago', elevenLabsId: 'th5FCJmMnbjdtjRCPt3A' },
    ],
    de: [
        { id: 'de-susi', name: 'Susi', elevenLabsId: 'v3V1d2rk6528UrLKRuy8' },
        { id: 'de-ben', name: 'Ben', elevenLabsId: 'aTTiK3YzK3dXETpuDE2h' },
        { id: 'de-laura', name: 'Laura', elevenLabsId: 'zKHQdbB8oaQ7roNTiDTK' },
        { id: 'de-marc', name: 'Marc', elevenLabsId: 'gGjaVIGkCSfKUIBYtNT2' },
        { id: 'de-emily', name: 'Emily', elevenLabsId: 'I592VybgtSQDGgm2P1db' },
        { id: 'de-christian', name: 'Christian', elevenLabsId: 'z1EhmmPwF0ENGYE8dBE6' },
    ],
    tr: [
        { id: 'tr-gokce', name: 'Gökçe', elevenLabsId: 'oPC5I9GKjMReiaM29gjY' },
        { id: 'tr-yunus', name: 'Yunus', elevenLabsId: 'Q5n6GDIjpN0pLOlycRFT' },
        { id: 'tr-elif', name: 'Elif', elevenLabsId: '4XsbOSxQHw4NUVaEeo2o' },
        { id: 'tr-hasan', name: 'Hasan', elevenLabsId: 'tILIOdKERNNbBHVEXk7I' },
        { id: 'tr-bade', name: 'Bade', elevenLabsId: 'yLicw52DLpAN2Snhr13z' },
        { id: 'tr-deniz', name: 'Deniz', elevenLabsId: 'UpM1SC0tOQ73AkE88QP4' },
    ],
    ar: [
        { id: 'ar-salma', name: 'Salma', elevenLabsId: 'a1KZUXKFVFDOb33I1uqr' },
        { id: 'ar-masry', name: 'Masry', elevenLabsId: 'LXrTqFIgiubkrMkwvOUr' },
        { id: 'ar-sara', name: 'Sara', elevenLabsId: 'JIAxGmc1VaVSBIoJ66Ck' },
        { id: 'ar-fahad', name: 'Fahad', elevenLabsId: 'YCN2uLvOoKxKJtRmeub3' },
        { id: 'ar-suhair', name: 'Suhair', elevenLabsId: 'ML7jGRDg4E9hIl5qEm1Z' },
        { id: 'ar-faseeh', name: 'Faseeh', elevenLabsId: 'p465ehWtOOchVbu0heUh' },
    ],
    zh: [
        { id: 'zh-xiaoxi', name: 'Xiaoxi', elevenLabsId: '9DMBSOAnMDPiFAsz1ZGK' },
        { id: 'zh-xinghe', name: 'Xinghe', elevenLabsId: 'lt7GBaCoAHWbT7JSZ5Xs' },
        { id: 'zh-bobo', name: 'Bobo', elevenLabsId: 's2LjOZIlsH2Yu4p6MtAK' },
        { id: 'zh-lin', name: 'Lin', elevenLabsId: 'UFDAUkGzdLAEJlINT3Fx' },
        { id: 'zh-yating', name: 'Yating', elevenLabsId: '5eoK8NqMBsMdqUmImHNs' },
        { id: 'zh-julian', name: 'Julian', elevenLabsId: 'j2FxFb20sd3xlm2pRaM5' },
    ],
    'zh-TW': [
        { id: 'zh-tw-yui', name: 'Yui', elevenLabsId: 'kGjJqO6wdwRN9iJsoeIC' },
        { id: 'zh-tw-yu', name: 'Yu', elevenLabsId: 'fQj4gJSexpu8RDE2Ii5m' },
        { id: 'zh-tw-katie', name: 'Katie', elevenLabsId: '2Ez8rB0zMaOCQPxh6sZj' },
        { id: 'zh-tw-evan', name: 'Evan', elevenLabsId: 'kbrsaic1zriFXx1pgRYN' },
        { id: 'zh-tw-lucy', name: 'Lucy', elevenLabsId: 'r4thHOi5MAZw256OxDPJ' },
        { id: 'zh-tw-john', name: 'John', elevenLabsId: 'w0tXN7GAJctiFipFow3L' },
    ],
    he: [],
    ko: [
        { id: 'ko-han', name: 'Han', elevenLabsId: '8jHHF8rMqMlg8if2mOUe' },
        { id: 'ko-yohan', name: 'Yohan', elevenLabsId: '4JJwo477JUAx3HV0T7n7' },
        { id: 'ko-ajin', name: 'Ajin', elevenLabsId: 'XfOUWwmaVeeoarsTYigF' },
        { id: 'ko-taek', name: 'Taek', elevenLabsId: 'rCm09Tf1yMYbOyCRLDyB' },
        { id: 'ko-rosa', name: 'Rosa', elevenLabsId: 'sf8Bpb1IU97NI9BHSMRf' },
        { id: 'ko-theo', name: 'Theo', elevenLabsId: 'CxErO97xpQgQXYmapDKX' },
    ],
    ro: [
        { id: 'ro-mirela', name: 'Mirela', elevenLabsId: 'neZC2DQ42NvDV1SyoMxN' },
        { id: 'ro-robert', name: 'Robert', elevenLabsId: 'b4bnZ9y3ZRH0myLzE2B5' },
        { id: 'ro-anca', name: 'Anca', elevenLabsId: 'GRHbHyXbUO8nF4YexVTa' },
        { id: 'ro-riko', name: 'Riko', elevenLabsId: 'sSwv2upGfSkOv4UZzNq0' },
        { id: 'ro-ana', name: 'Ana', elevenLabsId: 'urzoE6aZYmSRdFQ6215h' },
        { id: 'ro-alex', name: 'Alex', elevenLabsId: 'xHIzJ4zBhlGcvJscsdON' },
    ],
    uk: [
        { id: 'uk-solomiya', name: 'Solomiya', elevenLabsId: 'yMBZR4SLoc24wOJLWAB2' },
        { id: 'uk-artem', name: 'Artem', elevenLabsId: 'h9NSQvWZaC4NFusYsxT9' },
        { id: 'uk-yaryna', name: 'Yaryna', elevenLabsId: 'JOQst3wrnXwBfeTEW2ts' },
        { id: 'uk-rostyslav', name: 'Rostyslav', elevenLabsId: 'DzIJqawfETuCQYOtJWn6' },
        { id: 'uk-tetiana', name: 'Tetiana', elevenLabsId: 'CehF7WNVJBBFzuiecmg4' },
        { id: 'uk-roman', name: 'Roman', elevenLabsId: 'YNU4vLsch5CerDqxgcFS' },
    ],
    nl: [
        { id: 'nl-emma', name: 'Emma', elevenLabsId: 'OlBRrVAItyi00MuGMbna' },
        { id: 'nl-marceles', name: 'Marcèles', elevenLabsId: 'fzC7H9Y1bPn3gzVLtghe' },
        { id: 'nl-marleen', name: 'Marleen', elevenLabsId: 'KhYneopLIEaUSIqd0XIG' },
        { id: 'nl-berend', name: 'Berend', elevenLabsId: 'pb6qe8wKy786fK6M05tq' },
        { id: 'nl-lotte', name: 'Lotte', elevenLabsId: '8B6lPskx1bcErhNkFdqo' },
        { id: 'nl-thomas', name: 'Thomas', elevenLabsId: 'tvFp0BgJPrEXGoDhDIA4' },
    ],
    vi: [
        { id: 'vi-huyen', name: 'Huyen', elevenLabsId: 'foH7s9fX31wFFH2yqrFa' },
        { id: 'vi-trung', name: 'Trung', elevenLabsId: 'ueSxRO0nLF1bj93J2hVt' },
        { id: 'vi-lily', name: 'Lily', elevenLabsId: 'WFDoCi084FlAxSbpBEfC' },
        { id: 'vi-sang', name: 'Sang', elevenLabsId: 'HHDwc0HT9ofFuD9X5svc' },
        { id: 'vi-ngoc', name: 'Ngoc', elevenLabsId: 'Na15FlRRkMEDtEW4nVVP' },
        { id: 'vi-quan', name: 'Quan', elevenLabsId: '9Hdj1kO9xMZMRloyKLF0' },
    ],
    ja: [
        { id: 'ja-kaori', name: 'Kaori', elevenLabsId: 'G3EZ8O36A0x9lmeOtr0f' },
        { id: 'ja-asahi', name: 'Asahi', elevenLabsId: 'GKDaBI8TKSBJVhsCLD6n' },
        { id: 'ja-koryu', name: 'Koryu', elevenLabsId: '6KjeF79VZF00h2NU8wKp' },
        { id: 'ja-akira', name: 'Akira', elevenLabsId: 'CtUbzbpXB2NakSL8sYID' },
        { id: 'ja-haru', name: 'Haru', elevenLabsId: 'a0MsDWokG5Xsuji8g8er' },
        { id: 'ja-riku', name: 'Riku', elevenLabsId: 'KJje3wzepLiSIQjVGCB6' },
    ],
    it: [
        { id: 'it-ginevra', name: 'Ginevra', elevenLabsId: 'QITiGyM4owEZrBEf0QV8' },
        { id: 'it-marco', name: 'Marco', elevenLabsId: 'GcAgjAjkhWsmUd4GlPiv' },
        { id: 'it-rossana', name: 'Rossana', elevenLabsId: 'MuTiG4dbrEGYEy3XP4iP' },
        { id: 'it-lorenzo', name: 'Lorenzo', elevenLabsId: 'DTGwzA4YLrWB1FAT6Uas' },
        { id: 'it-beatrice', name: 'Beatrice', elevenLabsId: 'UnOINkXZ3yK4vVg3Iayj' },
        { id: 'it-felice', name: 'Felice', elevenLabsId: 'YWXroL1TL4NDznxN5Cy4' },
    ],
    ru: [
        { id: 'ru-elena', name: 'Elena', elevenLabsId: '0ArNnoIAWKlT4WweaVMY' },
        { id: 'ru-maxim', name: 'Maxim', elevenLabsId: '6YjFofyVXU1ASguf2hTJ' },
        { id: 'ru-alisa', name: 'Alisa', elevenLabsId: 't6lBrEl93uCiLR1Lgm8v' },
        { id: 'ru-artem', name: 'Artem', elevenLabsId: 'rQOBu7YxCDxGiFdTm28w' },
        { id: 'ru-nataly', name: 'Nataly', elevenLabsId: 'NhY0kyTmsKuEpHvDMngm' },
        { id: 'ru-alex', name: 'Alex', elevenLabsId: 'Yf6R00zzz1FcqeJZWZgy' },
    ],
    bg: [
        { id: 'bg-alice', name: 'Alice', elevenLabsId: 'nFDHiiq6cKsBvCnDGw4z' },
        { id: 'bg-kosta', name: 'Kosta', elevenLabsId: 'gdk0ZsvfAOobfbTtnx6p' },
        { id: 'bg-zori', name: 'Zori', elevenLabsId: 'Q7y69QlBd8K0CLYUdS1m' },
        { id: 'bg-angel', name: 'Angel', elevenLabsId: 'fTHgIWrzqf9w6dlUYUmH' },
        { id: 'bg-milena', name: 'Milena', elevenLabsId: 'M1ydWt7KnBCiuv4CnEDC' },
        { id: 'bg-plamen', name: 'Plamen', elevenLabsId: 'jgyLmTkhY8UmxDeAIimV' },
    ],
    cs: [
        { id: 'cs-iveta', name: 'Iveta', elevenLabsId: 'cdsC8hRgAbUgqS3LpRh7' },
        { id: 'cs-adam', name: 'Adam', elevenLabsId: 'uYFJyGaibp4N2VwYQshk' },
        { id: 'cs-andrejka', name: 'Andrejka', elevenLabsId: 'cgGE92SRuOxx5NVajOvx' },
        { id: 'cs-josef', name: 'Josef', elevenLabsId: 'RxVyXZsJK1kay0fTKgd2' },
        { id: 'cs-kristyna', name: 'Kristýna', elevenLabsId: 'ddTFUOkzYhNsqPMyUMfA' },
        { id: 'cs-david', name: 'David', elevenLabsId: '9MOV4DdePffpM2yTnNzR' },
    ],
    pl: [
        { id: 'pl-julia', name: 'Julia', elevenLabsId: '3U1eLgixPqHuRDH10Wyb' },
        { id: 'pl-ryszard', name: 'Ryszard', elevenLabsId: 'jJYvw04W4nFnH9II4y4C' },
        { id: 'pl-kinga', name: 'Kinga', elevenLabsId: 'hq1SDzCP9HutY7Ea9PAW' },
        { id: 'pl-marek', name: 'Marek', elevenLabsId: 'Tq9w09mAjuFKRAZRcBR5' },
        { id: 'pl-aleksandra', name: 'Aleksandra', elevenLabsId: 'NOWYzprzTwfZQqU76pBX' },
        { id: 'pl-kamil', name: 'Kamil', elevenLabsId: 'mr1ubFaLs5xVrh1EqWtc' },
    ],
    id: [
        { id: 'id-velora', name: 'Velora', elevenLabsId: 'TrU3igk19A4aIUi2GAA2' },
        { id: 'id-rafandra', name: 'Rafandra', elevenLabsId: 'QyA8e1kNBFg3cIlYmwLn' },
        { id: 'id-dian', name: 'Dian', elevenLabsId: 'pe7B9ARmuoCFCQQV4uGa' },
        { id: 'id-ongky', name: 'Ongky', elevenLabsId: '5YVVTVlHuEcIu0JBLbEF' },
        { id: 'id-zivana', name: 'Zivana', elevenLabsId: 'lbE9PVctW58gichtBi7E' },
        { id: 'id-adam', name: 'Adam', elevenLabsId: 'rvDCLNuPZ0Feu5abI1GR' },
    ],
    ms: [
        { id: 'ms-athira', name: 'Athira', elevenLabsId: 'BeIxObt4dYBRJLYoe1hU' },
        { id: 'ms-johari', name: 'Johari', elevenLabsId: 'lvNyQwaZPcGFiNUWWiVa' },
        { id: 'ms-shazrina', name: 'Shazrina', elevenLabsId: '15Y62ZlO8it2f5wduybx' },
        { id: 'ms-zain', name: 'Zain', elevenLabsId: 'SrWU271vZiNf2mrBhzL5' },
        { id: 'ms-nurin', name: 'Nurin', elevenLabsId: 'INmScOFtmeMGA4p0XRr1' },
        { id: 'ms-shahrul', name: 'Shahrul', elevenLabsId: 'G3mZ5fAxCu3ThFPWdD3D' },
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
