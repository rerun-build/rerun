import { z } from 'zod'

import { isRecord } from './record.js'

export const AI_REGIONS = ['global', 'eu', 'us'] as const

// Which OpenRouter address the calls Rerun pays for go through: openrouter.ai, eu.openrouter.ai or us.openrouter.ai.
export type AiRegion = (typeof AI_REGIONS)[number]

// What Jev, TypeSafe's decision model, reads a workspace's content for. No screen names Jev.
export const AI_HELPERS = ['screen', 'routing', 'checkins', 'industry', 'ideas'] as const

export type AiHelper = (typeof AI_HELPERS)[number]

export type AiDataSettings = { region: AiRegion; helpers: Record<AiHelper, boolean> }

// What an organization sets: the default of its workspaces, and whether their admins may change it.
export type OrganizationAiData = AiDataSettings & { workspacesMayChange: boolean }

// A coworker whose model a route does not offer; `agentId` is the one its face is drawn from (`agentAddress`).
export type OffRegionCoworker = { agentId: string; name: string; model: string }

export type CoworkersOffRegion = Partial<Record<AiRegion, OffRegionCoworker[]>>

// Jev is served from the global address only. A workspace on the US route still asks it there; the
// Europe route promises EU providers, so it asks nothing.
export const helpersRunIn = (region: AiRegion) => region !== 'eu'

export const aiHelperRuns = (settings: AiDataSettings, helper: AiHelper) => helpersRunIn(settings.region) && settings.helpers[helper]

export const allHelpers = (on: boolean): Record<AiHelper, boolean> => Object.fromEntries(AI_HELPERS.map(helper => [helper, on])) as Record<AiHelper, boolean>

export const DEFAULT_AI_DATA: AiDataSettings = { region: 'global', helpers: allHelpers(true) }

export const DEFAULT_ORGANIZATION_AI_DATA: OrganizationAiData = { ...DEFAULT_AI_DATA, workspacesMayChange: true }

export const aiRegionSchema = z.enum(AI_REGIONS)

export const aiDataSchema = z.object({
    region: aiRegionSchema.describe('Which OpenRouter route the Rerun credit and the hub use: `global`, `eu` (EU providers only) or `us` (US providers only).'),
    helpers: z
        .object(Object.fromEntries(AI_HELPERS.map(helper => [helper, z.boolean()])) as Record<AiHelper, z.ZodBoolean>)
        .describe('The features that read workspace content, each on or off: `screen` (injection protection), `routing` (smart routing), `checkins` (Chief of Staff check-ins), `industry` (industry detection), `ideas` (coworker suggestions). Off on the `eu` route whatever is stored.'),
})

export const organizationAiDataSchema = aiDataSchema.extend({
    workspacesMayChange: z.boolean().describe('Whether the admins of a workspace may change its settings themselves.'),
})

// A stored value, whatever its age: a helper it does not name stays on. Null when nothing usable is stored.
export function readAiData(stored: unknown): AiDataSettings | null {
    if (!isRecord(stored)) return null
    const region = AI_REGIONS.find(known => known === stored.region)
    if (!region) return null
    const helpers = allHelpers(true)
    if (isRecord(stored.helpers)) for (const helper of AI_HELPERS) if (typeof stored.helpers[helper] === 'boolean') helpers[helper] = stored.helpers[helper]
    return { region, helpers }
}

export function readOrganizationAiData(stored: unknown): OrganizationAiData {
    const settings = readAiData(stored) ?? DEFAULT_AI_DATA
    return { ...settings, workspacesMayChange: isRecord(stored) && typeof stored.workspacesMayChange === 'boolean' ? stored.workspacesMayChange : true }
}

const OPENROUTER_HOSTS: Record<AiRegion, string> = { global: 'openrouter.ai', eu: 'eu.openrouter.ai', us: 'us.openrouter.ai' }

// `https://eu.openrouter.ai/api/v1` for the Europe route: the same key, providers of that region only.
export const openRouterApiBase = (region: AiRegion = 'global') => `https://${OPENROUTER_HOSTS[region]}/api/v1`

// What a regional address answers for a model none of its providers serve.
const NOT_IN_REGION = 'No endpoints found supporting your data region'

export const isNotInRegionError = (body: string) => body.includes(NOT_IN_REGION)

const REGION_CHECK_TIMEOUT_MS = 5000

// Asked when an OpenRouter key is saved for a regional route: a key whose account cannot reach the
// route is refused there. An outage or a timeout lets the key through, as for OpenAI's regions.
export async function openRouterRegionProblem(region: AiRegion, key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<{ host: string } | null> {
    if (region === 'global' || !key) return null
    try {
        const res = await fetchImpl(`${openRouterApiBase(region)}/key`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(REGION_CHECK_TIMEOUT_MS) })
        if (res.status === 401 || res.status === 403) return { host: OPENROUTER_HOSTS[region] }
    } catch {
        return null
    }
    return null
}

// Who wrote a workspace's own settings: its admins on its Privacy page, or its organization from the
// console or the API. Stored beside them, never part of what the API takes.
export type AiDataSetBy = 'organization' | 'workspace'

export const withSetBy = (settings: AiDataSettings, setBy: AiDataSetBy) => ({ ...settings, setBy })

// The workspace's own settings that count: while its organization keeps its admins from changing them,
// only what the organization set for it does. What its admins chose is kept, for when it opens again.
export function ownAiData(own: unknown, organization: unknown): AiDataSettings | null {
    const settings = readAiData(own)
    if (!settings || readOrganizationAiData(organization).workspacesMayChange) return settings
    return isRecord(own) && own.setBy === 'organization' ? settings : null
}

// What a workspace runs with: its own choice, else its organization's default, else Rerun's.
export function effectiveAiData(own: unknown, organization: unknown): AiDataSettings {
    return ownAiData(own, organization) ?? readAiData(organization) ?? DEFAULT_AI_DATA
}
