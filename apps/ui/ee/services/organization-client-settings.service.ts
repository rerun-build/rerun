import 'server-only'

import type { ClientSettings, ClientSettingsPart } from '@rerun/cloud/organizations.server'

import { listConsoleAccess } from './organization-access-profiles.service'
import { loadAiModelsPage } from './organization-ai-profiles.service'
import { loadWorkspaceAiDataFor } from './organization-ai-data.service'
import { requireOrganizationContext, requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { loadWorkspaceProApps } from './organization-pro-apps.service'
import { loadWorkspaceReplays } from './organization-workspace-access.service'
import { loadWorkspaceModels } from './organization-workspace-models.service'
import { listOpenRouterModels } from './openrouter-catalog.service'

// What the page of a client shows under its people, each part read on its own once the page is there.
const READERS: { [Part in ClientSettingsPart]: (ctx: OrganizationContext, workspaceId: number) => Promise<ClientSettings[Part]> } = {
    access: async (ctx, workspaceId) => {
        await requireOrganizationWorkspace(ctx, workspaceId)
        const { profiles, custom } = await listConsoleAccess(ctx)
        return { profiles, own: custom.find(client => client.workspaceId === workspaceId)?.features ?? null }
    },
    models: async (ctx, workspaceId) => {
        await requireOrganizationWorkspace(ctx, workspaceId)
        // The profiles first: reading them writes the first one of an organization that has none.
        const { profiles, keys } = await loadAiModelsPage(ctx)
        const [own, openRouterModels] = await Promise.all([loadWorkspaceModels(ctx, workspaceId), listOpenRouterModels()])
        return { profiles, keys, own, openRouterModels }
    },
    aiData: loadWorkspaceAiDataFor,
    proApps: loadWorkspaceProApps,
    replays: loadWorkspaceReplays,
}

export async function readClientSettings<Part extends ClientSettingsPart>(part: Part, workspaceId: number): Promise<ClientSettings[Part]> {
    return READERS[part](await requireOrganizationContext(), workspaceId)
}
