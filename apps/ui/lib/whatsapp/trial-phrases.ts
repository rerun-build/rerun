import { generateObject } from 'ai'
import { z } from 'zod'

import { COPY_MODEL, hasOpenRouterKey, openrouter } from '@/lib/ai/openrouter'
import type { WhatsAppLanguage } from './templates'

// The phrase W2 slots into its template, read off what the company told us it needs. A null means
// the source does not hold one worth sending, and the message falls back to its generic words.

const PHRASE_MODEL = process.env.RERUN_WHATSAPP_PHRASE_MODEL ?? COPY_MODEL
const TIMEOUT_MS = 20_000
const SOURCE_LIMIT = 6000
const PHRASE_LIMIT = 90

const phraseSchema = z.object({ phrase: z.string().nullable() })

const LANGUAGE_NAMES: Record<WhatsAppLanguage, string> = { en: 'English', fr: 'French, addressing the person as "tu"', 'pt-BR': 'Brazilian Portuguese, addressing the person as "você"' }

// The message around the phrase is in the same language, so the sentence it completes is given in
// English and the phrase is written as it reads in the message's own language.
const rules = (language: WhatsAppLanguage) => `You write one short phrase that slots into a WhatsApp message an AI coworker sends to the person it works for.
Rules:
- Write it in ${LANGUAGE_NAMES[language]}. The sentence and the examples below are given in English: write the phrase that completes the same sentence in that language.
- Plain words, no quotes, no emoji, no markdown, no trailing period.
- Only facts present in the source. Never invent a number, a name or a result.
- At most 70 characters.
- Keep proper nouns (people, companies, cities, apps) capitalised.
- Return {"phrase": null} when the source does not clearly support a good phrase.`

async function phrase(task: string, source: string, language: WhatsAppLanguage): Promise<string | null> {
    const text = source.trim()
    if (!text || !hasOpenRouterKey()) return null
    try {
        const { object } = await generateObject({
            model: openrouter(PHRASE_MODEL),
            schema: phraseSchema,
            system: `${rules(language)}\n\n${task}`,
            prompt: text.slice(0, SOURCE_LIMIT),
            temperature: 0,
            abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        })
        const clean = object.phrase?.replace(/[*_~`"]/g, '').replace(/\s+/g, ' ').replace(/(?<![.\s])[.\s]+$/, '').trim()
        return clean && clean.length <= PHRASE_LIMIT ? clean : null
    } catch (err) {
        console.error('[whatsapp] phrase failed', err instanceof Error ? err.message : err)
        return null
    }
}

export function workActionPhrase(context: string, tool: string, language: WhatsAppLanguage): Promise<string | null> {
    return phrase(
        `The phrase completes: "Connect ${tool} and I can <phrase> for you, even when your computer is off." It is one concrete job this coworker could do in ${tool} for this company, picked from what the company told us it needs, as a verb phrase starting with a lower-case verb, without "to". Examples: "reply to your new leads within the hour", "follow up with the prospects who went quiet".`,
        context,
        language,
    )
}
