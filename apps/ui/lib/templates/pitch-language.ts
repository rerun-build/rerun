// The catalogue of templates is written in English: an email in another language gives a template's
// title and line in that language, read by a model at send time. No 'server-only': the lifecycle
// sweep runs it from a Trigger.dev task.
import { DEFAULT_LOCALE, type Locale } from '@rerun/i18n'
import { glossaryInstructions, LANGUAGE_NAMES } from '@rerun/i18n/glossary'
import glossary from '@rerun/i18n/glossary.json'
import { generateObject } from 'ai'
import { z } from 'zod'

import { hasOpenRouterKey, openrouter } from '@/lib/ai/openrouter'

const PITCH_MODEL = 'anthropic/claude-haiku-4.5'
const TIMEOUT_MS = 20_000

export type TemplatePitch = { title: string; line: string }

const pitchSchema = z.object({ title: z.string(), line: z.string() })

// Null when it could not be translated: the email then goes without it rather than in two languages.
export async function templatePitchIn(pitch: TemplatePitch, locale: Locale): Promise<TemplatePitch | null> {
    if (locale === DEFAULT_LOCALE) return pitch
    if (!hasOpenRouterKey()) return null
    try {
        const { object } = await generateObject({
            model: openrouter(PITCH_MODEL),
            schema: pitchSchema,
            system: [
                `You translate the title and the one-line description of an AI coworker template of Rerun from English to ${LANGUAGE_NAMES[locale] ?? locale}. They are quoted in an email to a customer.`,
                ...glossaryInstructions(glossary, locale),
                'Keep app and product names as they are. No quotes, no trailing period.',
            ].join('\n\n'),
            prompt: JSON.stringify(pitch),
            temperature: 0,
            abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        })
        const title = object.title.trim()
        const line = object.line.trim().replace(/[.\s]+$/, '')
        return title && line ? { title, line } : null
    } catch (err) {
        console.error('[templates] could not translate a pitch', locale, err instanceof Error ? err.message : err)
        return null
    }
}
