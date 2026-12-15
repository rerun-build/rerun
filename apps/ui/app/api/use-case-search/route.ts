import { getAdminEmail } from '@/lib/auth/admin'
import { libraryStatusesFor, sessionLibraryScope } from '@/lib/templates/library-scope'
import { libraryUseCases, rankUseCases } from '@/lib/templates/use-case-search'
import type { UseCaseRanking } from '@/lib/templates/use-cases'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// `available: false` only without an embedding key, for good: the library keeps its word-for-word
// search. A failure of the model is a 500, and only that search falls back to words.
export type UseCaseSearchAnswer = { available: true; ranking: UseCaseRanking } | { available: false }

// The use cases of the library the viewer is shown, closest in meaning to what they typed first, in
// any language. A route and not a server action: Next runs one action at a time per client, so a
// search the next keystroke replaced would hold back every action behind it, and could not be
// cancelled. Open to a visitor, like the library itself.
export async function GET(req: Request): Promise<Response> {
    const query = new URL(req.url).searchParams.get('q') ?? ''
    try {
        const supabase = createServiceRoleClient()
        const isAdmin = (await getAdminEmail()) !== null
        const useCases = await libraryUseCases(supabase, await sessionLibraryScope(supabase), libraryStatusesFor(isAdmin))
        const ranking = await rankUseCases(useCases, query)
        return Response.json((ranking ? { available: true, ranking } : { available: false }) satisfies UseCaseSearchAnswer)
    } catch (error) {
        console.error('[use-case-search] search by meaning failed, falling back to words', error)
        return Response.json({ error: 'Search failed' }, { status: 500 })
    }
}
