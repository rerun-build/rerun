import 'server-only'

import type { Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget, type TargetNeed } from '@/app/api/_services/chat.service'
import { AppError } from '@/lib/i18n/action-error'
import { closedCreditApps } from '@/lib/managed/billing'
import { type Edition, servesEdition, workspaceEdition } from '@/lib/services/editions'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

// Every catalog read leaves out the apps the workspace's edition cannot connect, wherever it comes
// from (search, browse, a template, the API, a coworker's own tools): one set per edition, kept a
// few minutes since the catalog changes by hand.
const HIDDEN_TTL_MS = 5 * 60 * 1000
let hiddenCache: { at: number; hidden: Promise<Record<Edition, Set<string>>> } | null = null

async function readHidden(): Promise<Record<Edition, Set<string>>> {
    const { data, error } = await selectAll(createServiceRoleClient(), 'services', ['slug', 'manifest'] as const, { enabled: true })
    if (error) throw new Error(`Could not read the catalog: ${error.message}`)
    const hidden: Record<Edition, Set<string>> = { classic: new Set(), white_label: new Set() }
    for (const row of data ?? []) {
        const parsed = serviceManifestSchema.safeParse(row.manifest)
        if (!parsed.success) continue
        for (const edition of ['classic', 'white_label'] as const) if (!servesEdition(parsed.data, edition)) hidden[edition].add(row.slug)
    }
    return hidden
}

async function hiddenSlugs(edition: Edition): Promise<Set<string>> {
    if (!hiddenCache || Date.now() - hiddenCache.at > HIDDEN_TTL_MS) {
        const hidden = readHidden()
        hiddenCache = { at: Date.now(), hidden }
        hidden.catch(() => {
            if (hiddenCache?.hidden === hidden) hiddenCache = null
        })
    }
    return (await hiddenCache.hidden)[edition]
}

// What a workspace is not offered: what its edition cannot connect, and the apps paid with a credit its
// organization closed.
async function hiddenIn(workspaceId: number): Promise<Set<string>> {
    const [byEdition, byCredit] = await Promise.all([workspaceEdition(workspaceId).then(hiddenSlugs), closedCreditApps(workspaceId)])
    return byCredit.length === 0 ? byEdition : new Set([...byEdition, ...byCredit])
}

// For a read that leaves them out in the query itself, so a page of the catalog keeps its size and
// its offset. No workspace: none.
export async function hiddenSlugsOf(workspaceId: number | undefined): Promise<string[]> {
    if (workspaceId === undefined) return []
    return [...(await hiddenIn(workspaceId))]
}

// No workspace (a caller signed out, a coworker without a machine yet): nothing is filtered.
export async function onlyServedInWorkspace<Row extends { slug: string }>(rows: Row[], workspaceId: number | undefined): Promise<Row[]> {
    if (workspaceId === undefined) return rows
    const hidden = await hiddenIn(workspaceId)
    return hidden.size === 0 ? rows : rows.filter(row => !hidden.has(row.slug))
}

export async function isServedInWorkspace(slug: string, workspaceId: number): Promise<boolean> {
    return !(await hiddenIn(workspaceId)).has(slug)
}

// The workspace whose machine the coworker runs on. Refused (no machine yet, switched off, out of
// reach), nothing is filtered: the sign-in itself still refuses what the edition does not offer
// (assertSignInOffered). Any other failure is thrown rather than read as "show everything".
export async function workspaceOfAgent(agentId: string, need: TargetNeed, actor?: Actor): Promise<number | undefined> {
    try {
        return (await resolveAgentTarget(agentId, need, actor)).conn.workspaceId
    } catch (err) {
        if (err instanceof AppError) return undefined
        throw err
    }
}
