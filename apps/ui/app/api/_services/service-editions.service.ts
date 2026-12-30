import 'server-only'

import type { Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget, type TargetNeed } from '@/app/api/_services/chat.service'
import { appOfService } from '@/lib/apps/catalog'
import { AppError } from '@/lib/i18n/action-error'
import { closedCreditApps } from '@/lib/managed/billing'
import { type Edition, servesEdition, workspaceEdition } from '@/lib/services/editions'
import { isPaidApp, serviceManifestSchema } from '@/lib/services/manifest'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'
import { isAppSlug } from '@rerun/cloud/apps'

// Every catalog read leaves out the apps the workspace's edition cannot connect and the ones another
// app replaced, wherever it comes from (search, browse, a template, the API, a coworker's own tools):
// read once and kept a few minutes, since the catalog changes by hand.
type CatalogRules = { unserved: Record<Edition, Set<string>>; notRunHere: Set<string>; replacements: Map<string, string> }

// Whether a row another app replaced is kept, from the slug of the one that replaced it. None by default.
type KeepReplaced = (replacement: string) => boolean
const KEEP_NONE: KeepReplaced = () => false

const RULES_TTL_MS = 5 * 60 * 1000
let rulesCache: { at: number; rules: Promise<CatalogRules> } | null = null

async function readRules(): Promise<CatalogRules> {
    const { data, error } = await selectAll(createServiceRoleClient(), 'services', ['slug', 'manifest', 'replaced_by'] as const, { enabled: true })
    if (error) throw new Error(`Could not read the catalog: ${error.message}`)
    const rows = data ?? []
    const enabled = new Set(rows.map(row => row.slug))
    const unserved: Record<Edition, Set<string>> = { classic: new Set(), white_label: new Set() }
    const notRunHere = new Set<string>()
    const replacements = new Map<string, string>()
    for (const row of rows) {
        // An app this install cannot run replaces nothing: the row it was to take over stays offered.
        if (row.replaced_by && enabled.has(row.replaced_by) && isAppSlug(appOfService(row.replaced_by))) replacements.set(row.slug, row.replaced_by)
        const parsed = serviceManifestSchema.safeParse(row.manifest)
        if (!parsed.success) continue
        if (isPaidApp(parsed.data) && !isAppSlug(appOfService(row.slug))) notRunHere.add(row.slug)
        for (const edition of ['classic', 'white_label'] as const) if (!servesEdition(parsed.data, edition)) unserved[edition].add(row.slug)
    }
    return { unserved, notRunHere, replacements }
}

async function catalogRules(): Promise<CatalogRules> {
    if (!rulesCache || Date.now() - rulesCache.at > RULES_TTL_MS) {
        const rules = readRules()
        rulesCache = { at: Date.now(), rules }
        rules.catch(() => {
            if (rulesCache?.rules === rules) rulesCache = null
        })
    }
    return rulesCache.rules
}

// What a workspace is not offered besides: what its edition cannot connect, and the apps paid with a credit
// its organization closed. No workspace (a caller signed out, a coworker without a machine yet): neither.
async function hiddenHere(workspaceId: number): Promise<string[]> {
    const [{ unserved }, edition, closed] = await Promise.all([catalogRules(), workspaceEdition(workspaceId), closedCreditApps(workspaceId)])
    return [...unserved[edition], ...closed]
}

async function hiddenSlugs(workspaceId: number | undefined, keepReplaced = KEEP_NONE): Promise<ReadonlySet<string>> {
    const { notRunHere, replacements } = await catalogRules()
    const replaced = [...replacements].flatMap(([slug, replacement]) => (keepReplaced(replacement) ? [] : [slug]))
    return new Set([...notRunHere, ...replaced, ...(workspaceId === undefined ? [] : await hiddenHere(workspaceId))])
}

// For a read that leaves them out in the query itself, so a page of the catalog keeps its size and
// its offset.
export async function hiddenSlugsOf(workspaceId: number | undefined, keepReplaced?: KeepReplaced): Promise<string[]> {
    return [...(await hiddenSlugs(workspaceId, keepReplaced))]
}

export async function onlyServedInWorkspace<Row extends { slug: string }>(rows: Row[], workspaceId: number | undefined, keepReplaced?: KeepReplaced): Promise<Row[]> {
    const hidden = await hiddenSlugs(workspaceId, keepReplaced)
    return hidden.size === 0 ? rows : rows.filter(row => !hidden.has(row.slug))
}

export async function isServedInWorkspace(slug: string, workspaceId: number): Promise<boolean> {
    return !(await hiddenSlugs(workspaceId)).has(slug)
}

// The app to connect today for one asked by its old name: a template, an onboarding answer, a card
// written before Slack and Telegram had one row each.
export async function currentServiceSlug(slug: string): Promise<string> {
    return (await catalogRules()).replacements.get(slug) ?? slug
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
