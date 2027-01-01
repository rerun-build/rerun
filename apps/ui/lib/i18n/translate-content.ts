import 'server-only'
import { glossaryInstructions, LANGUAGE_NAMES } from '@rerun/i18n/glossary'
import glossary from '@rerun/i18n/glossary.json'
import { generateObject } from 'ai'
import type { z } from 'zod'

import { openrouter } from '@/lib/ai/openrouter'

import { CONTENT_TRANSLATION_MODEL } from './content-translation'

const TIMEOUT_MS = 120_000

type ContentTranslation<T> = {
    /** Names the content in the logs. */
    tag: string
    locale: string
    /** What is translated and who reads it, given the language's name. */
    brief: (language: string) => string
    /** What each field is, and what must not change in it. */
    rules: string
    schema: z.ZodType<T>
    content: unknown
    /** How long the model may take: a long text needs more than the default. */
    timeoutMs?: number
    /** Why a translation must be dropped, null when it holds. */
    problemOf: (translated: T) => string | null
}

/** Content written in English, in another language of the app with the glossary's words. Null when it failed: the reader keeps the English. */
export async function translateContent<T>({ tag, locale, brief, rules, schema, content, timeoutMs = TIMEOUT_MS, problemOf }: ContentTranslation<T>): Promise<T | null> {
    try {
        const { object } = await generateObject({
            model: openrouter(CONTENT_TRANSLATION_MODEL),
            schema,
            system: [brief(LANGUAGE_NAMES[locale] ?? locale), ...glossaryInstructions(glossary, locale), rules].join('\n\n'),
            prompt: JSON.stringify(content, null, 2),
            temperature: 0,
            abortSignal: AbortSignal.timeout(timeoutMs),
        })
        const translated = object as T
        const problem = problemOf(translated)
        if (!problem) return translated
        console.error(`[${tag}] ${locale} translation dropped: ${problem}`)
    } catch (err) {
        console.error(`[${tag}] ${locale} translation failed`, err instanceof Error ? err.message : err)
    }
    return null
}
