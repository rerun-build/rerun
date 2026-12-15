import 'server-only'
import { createHash } from 'node:crypto'
import type { TemplateStatus } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cosineSimilarity } from 'ai'
import type { Database } from '@/app/api/database.types'
import { embedText, embedTexts } from '@/lib/services/embed'
import { toLibraryTemplates } from './library'
import { libraryRowsInScope, type LibraryScope } from './library-scope'
import { coworkerUseCases, useCaseDocument, type UseCase, type UseCaseRanking } from './use-cases'

// Measured on the 617 use cases of the catalogue with text-embedding-3-small: the right ones score
// 0.35 to 0.65, a French query about 0.1 below its English twin, and a query that means nothing tops
// out around 0.24. Under a share of the best score, the rest is noise next to what was found.
const RANK_FLOOR = 0.3
const RANK_MARGIN = 0.7
const QUERY_MAX_CHARS = 200

// The catalogue's texts change only when a template does, so their vectors are kept for the life of
// the process, keyed by the text itself: an edited use case is a new key, never a stale vector.
const MAX_KEPT = 5_000
const kept = new Map<string, Promise<number[] | null>>()

const keyOf = (text: string) => createHash('sha256').update(text).digest('base64')

function vectorsOf(texts: string[]): Promise<Array<number[] | null>> {
    const keys = texts.map(keyOf)
    // Read before a clear below can drop them: this search still needs every one.
    const found = new Map(keys.flatMap(key => (kept.has(key) ? [[key, kept.get(key)!] as const] : [])))
    const missing = [...new Map(keys.flatMap((key, index) => (found.has(key) ? [] : [[key, texts[index]] as const]))).entries()]
    if (missing.length > 0) {
        if (kept.size + missing.length > MAX_KEPT) kept.clear()
        const batch = embedTexts(missing.map(([, text]) => text))
        missing.forEach(([key], index) => {
            const vector = batch.then(vectors => vectors?.[index] ?? null)
            kept.set(key, vector)
            found.set(key, vector)
            // A failed or keyless batch is not kept: the next search asks again.
            vector.then(result => result === null && kept.delete(key), () => kept.delete(key))
        })
    }
    return Promise.all(keys.map(key => found.get(key)!))
}

function rankByScore(scored: UseCaseRanking): UseCaseRanking {
    const best = Math.max(0, ...scored.map(({ score }) => score))
    const cutoff = Math.max(RANK_FLOOR, best * RANK_MARGIN)
    return scored.filter(({ score }) => score >= cutoff).sort((a, b) => b.score - a.score)
}

// A search reads the library on every pause of the typing: what the viewer's scope holds is kept a
// minute, so a sentence typed in three goes reads the templates once.
const LIBRARY_KEPT_MS = 60_000
const libraries = new Map<string, { useCases: Promise<UseCase[]>; until: number }>()

export function libraryUseCases(supabase: SupabaseClient<Database>, scope: LibraryScope, statuses: TemplateStatus[]): Promise<UseCase[]> {
    const key = [scope.workspaceId, scope.organizationId, scope.organizationStaff, scope.rerunTemplates, statuses.join(',')].join('|')
    const now = Date.now()
    const known = libraries.get(key)
    if (known && known.until > now) return known.useCases

    for (const [other, entry] of libraries) if (entry.until <= now) libraries.delete(other)
    const useCases = libraryRowsInScope(supabase, scope, statuses).then(rows => toLibraryTemplates(rows).flatMap(coworkerUseCases).flatMap(coworker => coworker.useCases))
    const entry = { useCases, until: now + LIBRARY_KEPT_MS }
    libraries.set(key, entry)
    useCases.catch(() => libraries.get(key) === entry && libraries.delete(key))
    return useCases
}

// Null only when there is no embedding key (a self-hosted install): the library then keeps its
// word-for-word search. A failure of the model throws.
export async function rankUseCases(useCases: UseCase[], query: string): Promise<UseCaseRanking | null> {
    const q = query.trim().slice(0, QUERY_MAX_CHARS)
    if (!q) return []
    const [queryVector, vectors] = await Promise.all([embedText(q), vectorsOf(useCases.map(useCaseDocument))])
    if (!queryVector || vectors.some(vector => vector === null)) return null
    return rankByScore(useCases.map((useCase, index) => ({ id: useCase.id, score: cosineSimilarity(queryVector, vectors[index]!) })))
}
