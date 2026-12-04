import { mapWithConcurrency, sleep } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'
import { ALTERNATIVE_THRESHOLD, MANUAL_ALTERNATIVE_MODEL } from './alternatives'

// Rates which catalogue services can replace which, with TypeSafe's Jev decision model called
// through OpenRouter's decisions endpoint, and stores the pairs in `service_alternatives`.
//
// A service is always rated against the whole catalogue, one Score question per other service. A
// shortlist by embedding or by a Jev Choice missed a real alternative (brevo -> lumail). What keeps
// the cost linear instead is rating only what changed: a service added to the catalogue is rated
// against every other one, and every other one against it (`rateNewServices`). A full pass
// (`rateServices`) costs the square of the catalogue and is only needed when the question or the
// model changes.
//
// The relation is directed: Brevo replaces Mailchimp's transactional connector, not the reverse.
// Pairs an admin set by hand (`model = 'manual'`) are never touched.

const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions'
const MODEL = 'typesafe/jev-1.13'
// Pairs between this floor and the threshold are kept so a reader can widen its cut-off or queue
// them for review without a new run. Jev's answer to the same question drifts by about 0.08.
const STORED_FLOOR = 0.3
const PARALLEL_SERVICES = 6
// Rating the existing catalogue against the added services is one small request per service.
const PARALLEL_SMALL_REQUESTS = 24
const MAX_ATTEMPTS = 4
const DESCRIPTION_CHARS = 400
const QUESTIONS_PER_REQUEST = 50

const RELATION_LEVELS = [
    'Different job: someone who uses `service` could not use `candidate` to do what they use `service` for. This includes a product from the same company that does another job (a spreadsheet is not a document editor) and generic automation or integration platforms that connect many apps.',
    'Partial overlap: `candidate` covers one of the main features of `service`, but a user could not replace `service` with it for its core job.',
    'Same job: `candidate` is a direct replacement for `service`. A user could switch from `service` to `candidate` and keep doing the same core job.',
]

type CatalogService = { slug: string; name: string; category: string; summary: string; description: string }

type ScoreAnswer = { type: 'score'; score: number; probabilities: Record<string, number>; confidence: number }
type DecisionsResponse = { answers: Record<string, ScoreAnswer>; usage: { input_tokens: number; cost: number } }

export type RatedCandidate = { slug: string; sameJob: number; partial: number; score: number; confidence: number }
export type ServiceReport = { slug: string; alternatives: RatedCandidate[]; rejected: RatedCandidate[]; cost: number; tokens: number }
// `alternativeSlug`, an added service, rated as a replacement for `serviceSlug`, one already there.
export type IncomingPair = { serviceSlug: string; alternativeSlug: string; sameJob: number; confidence: number }
export type NewServicesRating = { outgoing: ServiceReport[]; incoming: IncomingPair[]; cost: number }

type ServiceAlternativeInsert = Database['public']['Tables']['service_alternatives']['Insert']
type Supabase = SupabaseClient<Database>

async function loadCatalog(supabase: Supabase): Promise<CatalogService[]> {
    const { data, error } = await selectAll(supabase, 'services', ['slug', 'name', 'category', 'summary', 'manifest'] as const, { enabled: true }, { column: 'slug' })
    if (error) throw error
    return data.map(row => ({
        slug: row.slug,
        name: row.name,
        category: row.category,
        summary: row.summary,
        description: ((row.manifest as { description?: string }).description ?? '').slice(0, DESCRIPTION_CHARS),
    }))
}

function describe(service: CatalogService) {
    return { name: service.name, category: service.category, summary: service.summary, description: service.description }
}

async function decide(state: unknown, questions: Record<string, unknown>, attempt = 1): Promise<DecisionsResponse> {
    const response = await fetch(DECISIONS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, state, questions }),
    })
    const retryable = response.status === 429 || response.status >= 500
    if (retryable && attempt < MAX_ATTEMPTS) {
        await sleep(2000 * attempt)
        return decide(state, questions, attempt + 1)
    }
    if (!response.ok) throw new Error(`Jev ${response.status}: ${await response.text()}`)
    return (await response.json()) as DecisionsResponse
}

async function rateBatch(service: CatalogService, candidates: CatalogService[]) {
    const questions = Object.fromEntries(
        candidates.map(candidate => [
            candidate.slug,
            {
                type: 'score',
                instructions: { question: 'How does `candidate` relate to `service`, the app described in the state?', service: service.name, candidate: describe(candidate) },
                criteria: RELATION_LEVELS,
            },
        ]),
    )
    return decide(describe(service), questions)
}

async function rateCandidates(service: CatalogService, candidates: CatalogService[]): Promise<{ rated: RatedCandidate[]; cost: number; tokens: number }> {
    const batches: CatalogService[][] = []
    for (let i = 0; i < candidates.length; i += QUESTIONS_PER_REQUEST) batches.push(candidates.slice(i, i + QUESTIONS_PER_REQUEST))
    const results = await Promise.all(batches.map(batch => rateBatch(service, batch)))
    const answers: Record<string, ScoreAnswer> = Object.assign({}, ...results.map(result => result.answers))
    const rated = candidates.map(candidate => {
        const answer = answers[candidate.slug]
        if (!answer) throw new Error(`Jev did not rate ${candidate.slug} for ${service.slug}`)
        return { slug: candidate.slug, sameJob: answer.probabilities['2'], partial: answer.probabilities['1'], score: answer.score, confidence: answer.confidence }
    })
    return {
        rated: rated.sort((a, b) => b.sameJob - a.sameJob),
        cost: results.reduce((sum, result) => sum + result.usage.cost, 0),
        tokens: results.reduce((sum, result) => sum + result.usage.input_tokens, 0),
    }
}

async function mapService(service: CatalogService, catalog: CatalogService[]): Promise<ServiceReport> {
    const { rated, cost, tokens } = await rateCandidates(
        service,
        catalog.filter(other => other.slug !== service.slug),
    )
    return {
        slug: service.slug,
        alternatives: rated.filter(candidate => candidate.sameJob >= ALTERNATIVE_THRESHOLD),
        rejected: rated.filter(candidate => candidate.sameJob < ALTERNATIVE_THRESHOLD),
        cost,
        tokens,
    }
}

function computedRow(serviceSlug: string, alternativeSlug: string, sameJob: number, confidence: number): ServiceAlternativeInsert {
    return { service_slug: serviceSlug, alternative_slug: alternativeSlug, probability: sameJob, confidence, model: MODEL }
}

async function insertRows(supabase: Supabase, rows: ServiceAlternativeInsert[]) {
    if (!rows.length) return
    const { error } = await supabase.from('service_alternatives').insert<ServiceAlternativeInsert>(rows)
    if (error) throw error
}

// Replaces the computed rows going out of the rated service.
async function writeOutgoing(supabase: Supabase, report: ServiceReport) {
    const { data: manualRows, error: manualError } = await selectMany(supabase, 'service_alternatives', ['alternative_slug'] as const, { service_slug: report.slug, model: MANUAL_ALTERNATIVE_MODEL })
    if (manualError) throw manualError
    const manualSlugs = new Set((manualRows ?? []).map(row => row.alternative_slug))
    const { error: deleteError } = await supabase.from('service_alternatives').delete().eq('service_slug', report.slug).neq('model', MANUAL_ALTERNATIVE_MODEL)
    if (deleteError) throw deleteError
    await insertRows(
        supabase,
        [...report.alternatives, ...report.rejected]
            .filter(candidate => candidate.sameJob >= STORED_FLOOR && !manualSlugs.has(candidate.slug))
            .map(candidate => computedRow(report.slug, candidate.slug, candidate.sameJob, candidate.confidence)),
    )
}

// Replaces the computed rows coming into the added services. It also clears the rows between two
// added services, which `writeOutgoing` writes again right after.
async function writeIncoming(supabase: Supabase, addedSlugs: string[], incoming: IncomingPair[]) {
    const { data: manualRows, error: manualError } = await selectMany(supabase, 'service_alternatives', ['service_slug', 'alternative_slug'] as const, { alternative_slug: addedSlugs, model: MANUAL_ALTERNATIVE_MODEL })
    if (manualError) throw manualError
    const manualPairs = new Set((manualRows ?? []).map(row => `${row.service_slug}\n${row.alternative_slug}`))
    const { error: deleteError } = await supabase.from('service_alternatives').delete().in('alternative_slug', addedSlugs).neq('model', MANUAL_ALTERNATIVE_MODEL)
    if (deleteError) throw deleteError
    await insertRows(
        supabase,
        incoming
            .filter(pair => pair.sameJob >= STORED_FLOOR && !manualPairs.has(`${pair.serviceSlug}\n${pair.alternativeSlug}`))
            .map(pair => computedRow(pair.serviceSlug, pair.alternativeSlug, pair.sameJob, pair.confidence)),
    )
}

export class UnknownServicesError extends Error {
    constructor(readonly slugs: string[]) {
        super(`Not an enabled service of the catalogue: ${slugs.join(', ')}`)
    }
}

function assertKey() {
    if (!process.env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set: the alternatives are rated by Jev through OpenRouter')
}

// Rates each service of `slugs` (every enabled service when empty) against the whole catalogue.
// With `write`, a service's outgoing rows are replaced as soon as it is rated.
export async function rateServices(slugs: string[], options: { write: boolean; onReport?: (report: ServiceReport) => void }): Promise<ServiceReport[]> {
    assertKey()
    const supabase = createServiceRoleClient()
    const catalog = await loadCatalog(supabase)
    const targets = slugs.length ? catalog.filter(service => slugs.includes(service.slug)) : catalog
    return mapWithConcurrency(targets, PARALLEL_SERVICES, async service => {
        const report = await mapService(service, catalog)
        if (options.write) await writeOutgoing(supabase, report)
        options.onReport?.(report)
        return report
    })
}

// Rates services just added to the catalogue both ways: each against the whole catalogue, and each
// service already there against them. Nothing is written until every rating has come back.
export async function rateNewServices(slugs: string[], options: { write: boolean }): Promise<NewServicesRating> {
    assertKey()
    const supabase = createServiceRoleClient()
    const catalog = await loadCatalog(supabase)
    const added = catalog.filter(service => slugs.includes(service.slug))
    const missing = slugs.filter(slug => !added.some(service => service.slug === slug))
    if (missing.length) throw new UnknownServicesError(missing)
    const existing = catalog.filter(service => !slugs.includes(service.slug))

    const outgoing = await mapWithConcurrency(added, PARALLEL_SERVICES, service => mapService(service, catalog))
    const ratedExisting = await mapWithConcurrency(existing, PARALLEL_SMALL_REQUESTS, async service => ({ service, ...(await rateCandidates(service, added)) }))
    const incoming = ratedExisting.flatMap(({ service, rated }) => rated.map(candidate => ({ serviceSlug: service.slug, alternativeSlug: candidate.slug, sameJob: candidate.sameJob, confidence: candidate.confidence })))

    if (options.write) {
        await writeIncoming(supabase, slugs, incoming)
        for (const report of outgoing) await writeOutgoing(supabase, report)
    }
    const cost = outgoing.reduce((sum, report) => sum + report.cost, 0) + ratedExisting.reduce((sum, rating) => sum + rating.cost, 0)
    return { outgoing, incoming, cost }
}
