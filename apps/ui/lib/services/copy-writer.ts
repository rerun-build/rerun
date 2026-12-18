import { mapWithConcurrency } from '@rerun/contracts'
import { DEFAULT_LOCALE, LOCALES } from '@rerun/i18n'
import { glossaryInstructions, LANGUAGE_NAMES } from '@rerun/i18n/glossary'
import glossary from '@rerun/i18n/glossary.json'
import type { SupabaseClient } from '@supabase/supabase-js'
import { generateObject } from 'ai'
import { z } from 'zod'

import type { Database, Json } from '@/app/api/database.types'
import { hasOpenRouterKey, openrouter } from '@/lib/ai/openrouter'
import { CONTENT_TRANSLATION_MODEL } from '@/lib/i18n/content-translation'
import { selectAll } from '@/supabase/supabase-helpers'

import { parseServiceCopyTranslations, serviceCopySource, staleServiceCopyLocales } from './localized-copy'

// Writes the copy the phone's "Vault and connectors" shows for an app: `can`, the one sentence of what
// the coworkers will do with it, and both sentences (`summary`, `can`) in every other language. Run by
// `scripts/service-copy.ts` (the add-service skill, the release task of the first fill), never on a
// request: the catalogue is written through the Supabase MCP, not through the hub.

type Supabase = SupabaseClient<Database>
type ServiceUpdate = Database['public']['Tables']['services']['Update']

const COPY_COLUMNS = ['slug', 'name', 'category', 'summary', 'can', 'summary_i18n', 'can_i18n', 'manifest'] as const
const TARGET_LOCALES = LOCALES.filter(locale => locale !== DEFAULT_LOCALE)
const SERVICES_PER_REQUEST = 20
const PARALLEL_REQUESTS = 4
const TIMEOUT_MS = 180_000
const DESCRIPTION_CHARS = 400

type CopyRow = { slug: string; name: string; category: string; summary: string; can: string; summary_i18n: Json; can_i18n: Json; manifest: Json }

export type CopyReport = { slug: string; can?: string; locales?: string[] }

const chunk = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, at * size + size))

async function readServices(supabase: Supabase, slugs: string[]): Promise<CopyRow[]> {
    const { data, error } = await selectAll(supabase, 'services', COPY_COLUMNS, slugs.length ? { enabled: true, slug: slugs } : { enabled: true }, { column: 'slug' })
    if (error) throw new Error(error.message)
    return data ?? []
}

const descriptionOf = (row: CopyRow) => {
    const manifest = row.manifest as { description?: unknown } | null
    return typeof manifest?.description === 'string' ? manifest.description.slice(0, DESCRIPTION_CHARS) : ''
}

const CAN_SYSTEM = [
    'You write one sentence for the catalogue of apps of Rerun, a product where AI coworkers do work for a team. The sheet that connects an app says what the coworkers will do with it once it is connected.',
    'Write in English, one sentence of 10 to 22 words, starting with "Your coworkers will". Name two or three concrete things they do with the app, in plain words a non-technical person reads at a glance (read, sort, send, prepare, follow, update). No marketing, no adjectives about the app, no exclamation, no em dash, no mention of AI or of Rerun.',
    'Example for Gmail: "Your coworkers will read, sort and send your emails, and draft replies for you."',
].join('\n\n')

const canSchema = z.object({ sentences: z.array(z.object({ slug: z.string(), can: z.string() })) })

export function acceptableCan(can: string): boolean {
    const sentence = can.trim()
    return sentence.startsWith('Your coworkers will') && sentence.length <= 220 && !sentence.includes('—')
}

async function writeCanBatch(rows: CopyRow[]): Promise<Map<string, string>> {
    const { object } = await generateObject({
        model: openrouter(CONTENT_TRANSLATION_MODEL),
        schema: canSchema,
        system: CAN_SYSTEM,
        prompt: JSON.stringify(rows.map(row => ({ slug: row.slug, name: row.name, category: row.category, summary: row.summary, description: descriptionOf(row) })), null, 2),
        temperature: 0,
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const asked = new Set(rows.map(row => row.slug))
    return new Map(object.sentences.filter(entry => asked.has(entry.slug) && acceptableCan(entry.can)).map(entry => [entry.slug, entry.can.trim()]))
}

// `overwrite`: write the sentence again even where one exists (a change of the instructions).
export async function writeServiceCan(supabase: Supabase, options: { slugs?: string[]; overwrite?: boolean; write: boolean }): Promise<CopyReport[]> {
    if (!hasOpenRouterKey()) throw new Error('OPENROUTER_API_KEY is not set')
    const rows = (await readServices(supabase, options.slugs ?? [])).filter(row => options.overwrite || !row.can.trim())
    const written = new Map<string, string>()
    await mapWithConcurrency(chunk(rows, SERVICES_PER_REQUEST), PARALLEL_REQUESTS, async batch => {
        for (const [slug, can] of await writeCanBatch(batch)) written.set(slug, can)
    })
    if (options.write)
        await mapWithConcurrency([...written], PARALLEL_REQUESTS * 4, async ([slug, can]) => {
            const { error } = await supabase.from('services').update<ServiceUpdate>({ can }).eq('slug', slug)
            if (error) throw new Error(`${slug}: ${error.message}`)
        })
    return [...written].map(([slug, can]) => ({ slug, can }))
}

const translationSchema = z.object({ services: z.array(z.object({ slug: z.string(), summary: z.string(), can: z.string() })) })

function translateSystem(locale: string): string {
    return [
        `You translate the catalogue of apps of Rerun, a product where AI coworkers do work for a team, from English to ${LANGUAGE_NAMES[locale] ?? locale}. The person reads them on their phone, in their interface language.`,
        ...glossaryInstructions(glossary, locale),
        'Each app has a `summary` (what the app is) and a `can` (what the coworkers will do with it). Translate both, keep the names of apps and products as they are, keep one sentence each. An empty English text stays empty.',
    ].join('\n\n')
}

type Translated = { summary: string; can: string }

async function translateBatch(rows: CopyRow[], locale: string): Promise<Map<string, Translated>> {
    const { object } = await generateObject({
        model: openrouter(CONTENT_TRANSLATION_MODEL),
        schema: translationSchema,
        system: translateSystem(locale),
        prompt: JSON.stringify(rows.map(row => ({ slug: row.slug, name: row.name, summary: row.summary, can: row.can })), null, 2),
        temperature: 0,
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const bySlug = new Map(rows.map(row => [row.slug, row]))
    const translated = new Map<string, Translated>()
    for (const entry of object.services) {
        const row = bySlug.get(entry.slug)
        if (!row) continue
        if (row.summary.trim() && !entry.summary.trim()) continue
        if (row.can.trim() && !entry.can.trim()) continue
        translated.set(entry.slug, { summary: entry.summary.trim(), can: entry.can.trim() })
    }
    return translated
}

const needsLocale = (row: CopyRow, locale: string) => staleServiceCopyLocales(row.summary, row.summary_i18n, [locale]).length > 0 || staleServiceCopyLocales(row.can, row.can_i18n, [locale]).length > 0

// Translates the languages a service lacks, or whose sentence was made from an older English one. A
// language that fails stays in English until the next run. Without an OpenRouter key nothing is
// translated and the phone shows the English.
export async function translateServiceCopy(supabase: Supabase, options: { slugs?: string[]; locales?: string[]; write: boolean }): Promise<CopyReport[]> {
    if (!hasOpenRouterKey()) throw new Error('OPENROUTER_API_KEY is not set')
    const rows = await readServices(supabase, options.slugs ?? [])
    const locales = options.locales?.length ? TARGET_LOCALES.filter(locale => options.locales?.includes(locale)) : TARGET_LOCALES
    const done = new Map<string, Map<string, Translated>>()
    const jobs = locales.flatMap(locale =>
        chunk(
            rows.filter(row => needsLocale(row, locale)),
            SERVICES_PER_REQUEST,
        ).map(batch => ({ locale, batch })),
    )
    await mapWithConcurrency(jobs, PARALLEL_REQUESTS, async ({ locale, batch }) => {
        try {
            for (const [slug, translated] of await translateBatch(batch, locale)) {
                const bySlug = done.get(slug) ?? new Map<string, Translated>()
                bySlug.set(locale, translated)
                done.set(slug, bySlug)
            }
        } catch (err) {
            console.error(`[service-copy] ${locale} failed`, err instanceof Error ? err.message : err)
        }
    })
    const rowOf = new Map(rows.map(row => [row.slug, row]))
    const reports: CopyReport[] = []
    for (const [slug, byLocale] of done) {
        const row = rowOf.get(slug)
        if (!row) continue
        const summary_i18n = { ...parseServiceCopyTranslations(row.summary_i18n) }
        const can_i18n = { ...parseServiceCopyTranslations(row.can_i18n) }
        for (const [locale, translated] of byLocale) {
            if (row.summary.trim()) summary_i18n[locale] = { text: translated.summary, source: serviceCopySource(row.summary) }
            if (row.can.trim()) can_i18n[locale] = { text: translated.can, source: serviceCopySource(row.can) }
        }
        reports.push({ slug, locales: [...byLocale.keys()] })
        if (!options.write) continue
        const { error } = await supabase.from('services').update<ServiceUpdate>({ summary_i18n, can_i18n }).eq('slug', slug)
        if (error) throw new Error(`${slug}: ${error.message}`)
    }
    return reports
}
