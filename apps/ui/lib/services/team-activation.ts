import { parseServiceRegistryKey } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'
import { isPreRegistered } from '@/lib/mcp-oauth'
import { trimSlash } from '@/lib/net/trim-slash'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { serviceManifestSchema } from './manifest'
import type { ServiceSearchResult } from './types'

// An app its provider bills Rerun for by connection (services.team_activation): the catalogue shows it,
// and only the workspaces the team turned it on for connect it (service_activations). An account already
// connected keeps working and may be lent to another coworker: only a new sign-in is refused. Read at
// each call, never kept, so turning it on shows at once.

type LockedApp = { slug: string; name: string; mcpUrls: string[] }

export const TEAM_ACTIVATION_REASON =
    'Only turned on by our team, on request, because it comes with extra costs. Do not offer to connect it: tell the user to contact support to have it turned on for their workspace.'

function mcpUrlsOf(manifest: unknown): string[] {
    const parsed = serviceManifestSchema.safeParse(manifest)
    return parsed.success ? parsed.data.authMethods.flatMap(method => method.mcpServers.flatMap(server => server.url ?? [])) : []
}

// No workspace (a caller signed out, a coworker without a machine yet): none was turned on.
async function lockedApps(workspaceId: number | undefined): Promise<LockedApp[]> {
    const supabase = createServiceRoleClient()
    const { data: apps, error } = await selectMany(supabase, 'services', ['slug', 'name', 'manifest'] as const, { team_activation: true })
    if (error) throw new Error(`Could not read the apps turned on by the team: ${error.message}`)
    if (!apps?.length) return []
    const activated = new Set<string>()
    if (workspaceId !== undefined) {
        const { data, error: failed } = await selectMany(supabase, 'service_activations', ['service_slug'] as const, { workspace_id: workspaceId })
        if (failed) throw new Error(`Could not read the apps turned on for workspace ${workspaceId}: ${failed.message}`)
        for (const row of data ?? []) activated.add(row.service_slug)
    }
    return apps.filter(app => !activated.has(app.slug)).map(app => ({ slug: app.slug, name: app.name, mcpUrls: mcpUrlsOf(app.manifest) }))
}

export async function lockedSlugs(workspaceId: number | undefined): Promise<ReadonlySet<string>> {
    return new Set((await lockedApps(workspaceId)).map(app => app.slug))
}

export async function withoutLockedApps<Row extends { slug: string }>(rows: Row[], workspaceId: number | undefined): Promise<Row[]> {
    const locked = await lockedSlugs(workspaceId)
    return rows.filter(row => !locked.has(row.slug))
}

// The results of a catalogue read, each app the workspace has to ask for saying so. One the coworker
// already uses is left as it is.
export async function markLockedApps(results: ServiceSearchResult[], workspaceId: number | undefined): Promise<ServiceSearchResult[]> {
    const locked = await lockedSlugs(workspaceId)
    return results.map(result => (locked.has(result.slug) && !result.installed ? { ...result, needsTeamActivation: true, setupReason: TEAM_ACTIVATION_REASON } : result))
}

function refuse(app: LockedApp | undefined): void {
    if (app) throw new AppError('appNeedsTeamActivation', { name: app.name })
}

export async function assertAppActivated(workspaceId: number | undefined, slugOrKey: string): Promise<void> {
    const { slug } = parseServiceRegistryKey(slugOrKey)
    refuse((await lockedApps(workspaceId)).find(app => app.slug === slug))
}

// A client Rerun registered serves the whole origin, whatever the path: any address of it is billed.
function sameServer(url: string, appUrl: string): boolean {
    if (!URL.canParse(url) || !URL.canParse(appUrl)) return false
    const [asked, app] = [new URL(url), new URL(appUrl)]
    return asked.host === app.host && (isPreRegistered(appUrl) || trimSlash(asked.pathname) === trimSlash(app.pathname))
}

export async function assertMcpServerActivated(workspaceId: number, mcpUrl: string): Promise<void> {
    refuse((await lockedApps(workspaceId)).find(app => app.mcpUrls.some(url => sameServer(mcpUrl, url))))
}

export function isTeamActivationRefusal(err: unknown): boolean {
    return err instanceof AppError && err.code === 'appNeedsTeamActivation'
}
