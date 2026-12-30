import type { AiRegion } from '@rerun/contracts'

import { catalogUsagePrice } from '@/lib/managed/billing'
import { sanitizeIlike } from '@/lib/search/ilike'
import { type Edition, manifestForEdition } from '@/lib/services/editions'
import { embedText, toVectorLiteral } from '@/lib/services/embed'
import { defaultMethod, goesThroughThirdParty, isPaidApp, predictInstall, requiredSecretInputs, serviceManifestSchema, takesSeveralAccounts } from '@/lib/services/manifest'
import { rerankRelevant } from '@/lib/services/rerank'
import type { AgentServiceStatus, ServiceSearchResult } from '@/lib/services/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { currentServiceSlug } from './service-editions.service'

// Recall floor for the vector retrieval. Kept low on purpose: pgvector only shortlists
// candidates, and the Haiku re-rank (lib/services/rerank.ts) does the actual relevance
// gating. Query-to-document similarities with text-embedding-3-small are compressed (a
// genuine match like "refund a customer" → Stripe scores ~0.21), so a low floor avoids
// dropping real matches before the model ever sees them.
const CANDIDATE_FLOOR = 0.15
const CANDIDATE_COUNT = 10

// Default page size for the paginated catalog browse (no query).
const BROWSE_PAGE_SIZE = 60

// Cap on the literal name lookup merged ahead of the semantic results, so a broad substring
// (e.g. "a") can't flood the list before the semantic matches.
const LITERAL_MATCH_LIMIT = 25

// Fallback only: if the re-rank model is unavailable we degrade to the raw vector ranking,
// keeping the top hit and others within this fraction of it.
const RELATIVE_MARGIN = 0.65

const CONNECTED_SETUP: ReturnType<typeof predictInstall> = { outcome: 'active', reason: 'Installed and signed in, its tools are ready.' }

type CatalogRow = { slug: string; name: string; category: string; summary: string; icon: string | null; manifest: unknown; verified?: boolean }

// `edition`: the ways of connecting the workspace is offered, so a method of the other edition never
// shows in what the result says about connecting.
function toSearchResult(s: CatalogRow, installed: Map<string, AgentServiceStatus>, edition: Edition, similarity?: number): ServiceSearchResult {
    const full = serviceManifestSchema.parse(s.manifest)
    const manifest = manifestForEdition(full, edition) ?? full
    const status = installed.get(s.slug) ?? null
    // A prediction of what an install would ask for, read next to a working connection, made a
    // coworker doubt it (RER-575).
    const prediction = status === 'active' ? CONNECTED_SETUP : predictInstall(manifest, status !== null)
    return {
        slug: s.slug,
        name: s.name,
        category: s.category,
        summary: s.summary,
        icon: s.icon,
        requiresSecrets: requiredSecretInputs(defaultMethod(manifest)).length > 0,
        setup: prediction.outcome,
        setupReason: prediction.reason,
        installed: status === 'active',
        installStatus: status,
        verified: Boolean(s.verified),
        multiInstance: takesSeveralAccounts(manifest),
        thirdParty: goesThroughThirdParty(manifest.authMethods),
        ...(isPaidApp(manifest) ? { paidApp: true } : {}),
        ...(catalogUsagePrice(manifest) ? { creditSold: true } : {}),
        ...(similarity === undefined ? {} : { similarity }),
    }
}

// Vector shortlist shared by search and use-case suggestion: embed the query, let pgvector
// return the semantically closest candidates. Falls back to a keyword substring match when
// there's no query, no embedding key, or the vector retrieval surfaced nothing. `viaVector`
// tells the caller whether the rows carry meaningful similarities (worth re-ranking) or came
// from the keyword fallback.
async function shortlistCandidates(
    supabase: ReturnType<typeof createServiceRoleClient>,
    q: string,
    category: string | undefined,
    vectorCount: number,
    keywordLimit = 50,
    region: AiRegion = 'global',
): Promise<{ rows: Array<CatalogRow & { similarity?: number }>; viaVector: boolean }> {
    if (q) {
        const embedding = await embedText(q, region).catch(() => null)
        if (embedding) {
            const { data } = await supabase.rpc('match_services', {
                query_embedding: toVectorLiteral(embedding),
                match_count: vectorCount,
                match_threshold: CANDIDATE_FLOOR,
                filter_category: category ?? undefined,
            })
            const rows = (data ?? []) as Array<CatalogRow & { similarity: number }>
            if (rows.length > 0) return { rows, viaVector: true }
        }
    }

    const filters: Record<string, unknown> = { enabled: true }
    if (category) filters.category = category
    const { data } = await selectMany(supabase, 'services', ['slug', 'name', 'category', 'summary', 'icon', 'manifest', 'verified'] as const, filters, { column: 'name' }, keywordLimit)
    const ql = q.toLowerCase()
    const rows = (data ?? []).filter(s => !ql || s.name.toLowerCase().includes(ql) || s.summary.toLowerCase().includes(ql) || s.slug.toLowerCase().includes(ql))
    return { rows, viaVector: false }
}

const LITERAL_COLS = ['slug', 'name', 'category', 'summary', 'icon', 'manifest', 'verified'] as const

// Literal name search, straight from the database — the "classic" lookup that always finds a
// service by its name/slug even when the semantic re-rank would drop it. A single substring
// `ilike` OR'd across name, slug and summary, ranked so name/slug hits come before summary-only
// hits and an exact/prefix name match floats to the top.
async function literalMatches(
    supabase: ReturnType<typeof createServiceRoleClient>,
    q: string,
    category: string | undefined,
    limit: number,
): Promise<CatalogRow[]> {
    const esc = sanitizeIlike(q)
    if (!esc) return []

    const pattern = `%${esc}%`
    const filters = {
        enabled: true,
        ...(category ? { category } : {}),
        or: { name: { ilike: pattern }, slug: { ilike: pattern }, summary: { ilike: pattern } },
    }
    const { data } = await selectMany(supabase, 'services', LITERAL_COLS, filters, { column: 'name' }, limit)

    const ql = q.toLowerCase()
    const rank = (s: CatalogRow): number => {
        const nm = s.name.toLowerCase()
        if (nm === ql) return 0
        if (nm.startsWith(ql)) return 1
        if (nm.includes(ql)) return 2
        if (s.slug.toLowerCase().includes(ql)) return 3
        return 4
    }
    return ((data ?? []) as CatalogRow[]).slice().sort((a, b) => rank(a) - rank(b))
}

// Shared search core: a literal name lookup merged ahead of the semantic vector retrieval +
// Haiku re-rank, with a keyword substring fallback. Literal name/slug matches are surfaced
// first and bypass the re-rank gate (they are exactly what the user typed), then the semantic
// results fill in, deduped by slug. The `installed` map is the only per-agent input — pass an
// empty map for the agent-less catalog browse.
// `region`: the route of the workspace whose coworker searches, which embeds and re-ranks its query.
export async function searchCatalog(installed: Map<string, AgentServiceStatus>, edition: Edition, query?: string, category?: string, region: AiRegion = 'global'): Promise<ServiceSearchResult[]> {
    const supabase = createServiceRoleClient()
    const q = (query ?? '').trim()

    if (!q) {
        const { rows } = await shortlistCandidates(supabase, q, category, CANDIDATE_COUNT)
        return rows.map(s => toSearchResult(s, installed, edition))
    }

    const [literal, semantic] = await Promise.all([
        literalMatches(supabase, q, category, LITERAL_MATCH_LIMIT),
        semanticCatalog(supabase, installed, edition, q, category, region),
    ])

    const seen = new Set<string>()
    const merged: ServiceSearchResult[] = []
    for (const s of literal.map(r => toSearchResult(r, installed, edition))) {
        if (seen.has(s.slug)) continue
        seen.add(s.slug)
        merged.push(s)
    }
    for (const s of semantic) {
        if (seen.has(s.slug)) continue
        seen.add(s.slug)
        merged.push(s)
    }
    return merged
}

// Semantic half of searchCatalog: vector shortlist + Haiku re-rank, with the keyword substring
// fallback when embeddings are unavailable. Assumes a non-empty query.
async function semanticCatalog(
    supabase: ReturnType<typeof createServiceRoleClient>,
    installed: Map<string, AgentServiceStatus>,
    edition: Edition,
    q: string,
    category: string | undefined,
    region: AiRegion,
): Promise<ServiceSearchResult[]> {
    const { rows, viaVector } = await shortlistCandidates(supabase, q, category, CANDIDATE_COUNT, undefined, region)

    if (viaVector) {
        const vrows = rows as Array<CatalogRow & { similarity: number }>
        const bySlug = new Map(vrows.map(r => [r.slug, r]))
        try {
            // Haiku keeps only the candidates that genuinely match — or none, in
            // which case the semantic half is empty and only literal matches remain.
            const ranked = await rerankRelevant(q, vrows.map(r => ({ slug: r.slug, name: r.name, summary: r.summary })), region)
            const ordered = ranked.map(slug => bySlug.get(slug)).filter((r): r is CatalogRow & { similarity: number } => Boolean(r))
            return ordered.map(s => toSearchResult(s, installed, edition, s.similarity))
        } catch {
            // Re-rank unavailable → degrade to the raw vector ranking with a
            // relative cutoff rather than black-holing the search.
            const cutoff = vrows[0].similarity * RELATIVE_MARGIN
            return vrows.filter(s => s.similarity >= cutoff).map(s => toSearchResult(s, installed, edition, s.similarity))
        }
    }

    return rows.map(s => toSearchResult(s, installed, edition))
}

// Semantic catalog search with no agent context. Same pipeline as searchServices, but `installed`
// is always empty since there is no agent to install into.
export async function searchCatalogServices(query?: string, category?: string, edition: Edition = 'classic'): Promise<ServiceSearchResult[]> {
    return searchCatalog(new Map(), edition, query, category)
}

// Paginated catalog browse without an agent context. No per-agent install state, so `installed`
// is always false. Ordered by (category, name) for a stable, groupable infinite scroll; the
// caller keeps loading pages until a short one comes back.
// `except`: the apps left out (hiddenSlugsOf), in the query so the page keeps its size.
export async function listCatalogServices(opts?: { category?: string; limit?: number; offset?: number; except?: string[]; edition?: Edition }, installed: Map<string, AgentServiceStatus> = new Map()): Promise<ServiceSearchResult[]> {
    const supabase = createServiceRoleClient()
    const limit = opts?.limit ?? BROWSE_PAGE_SIZE
    const offset = opts?.offset ?? 0

    const { data } = await selectMany(supabase, 'services', ['slug', 'name', 'category', 'summary', 'icon', 'manifest', 'verified'] as const, { enabled: true, category: opts?.category || undefined, slug: { notIn: opts?.except ?? [] } }, [{ column: 'category' }, { column: 'name' }], limit, offset)

    return (data ?? []).map(s => toSearchResult(s, installed, opts?.edition ?? 'classic'))
}

// Resolve full catalog metadata for a specific set of slugs. Seeds the agent-creation
// dialog's tile cache in "finish setup" mode, where the checklist slugs may fall outside the
// browse pages loaded — so their tiles/icons still render.
export async function getCatalogServicesBySlugs(slugs: string[]): Promise<ServiceSearchResult[]> {
    if (slugs.length === 0) return []
    const supabase = createServiceRoleClient()
    const asked = [...new Set([...slugs, ...(await Promise.all(slugs.map(currentServiceSlug)))])]
    const { data } = await selectMany(supabase, 'services', ['slug', 'name', 'category', 'summary', 'icon', 'manifest', 'verified'] as const, { slug: { in: asked }, enabled: true })
    return (data ?? []).map(s => toSearchResult(s, new Map(), 'classic'))
}
