'use server'

import { aiDataSchema, organizationAiDataSchema, type AiDataSettings, type OrganizationAiData } from '@rerun/contracts'
import { z } from 'zod'

import { loadOrganizationAiData, loadWorkspaceAiDataFor, saveOrganizationAiData, saveWorkspaceAiDataFor, type WorkspaceAiDataOfOrganization } from '@/ee/services/organization-ai-data.service'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const workspaceIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)

// The route and the features of its workspaces, owners only: the route decides which providers its key pays.
export async function loadOrganizationAiDataAction(): Promise<Result<{ aiData: OrganizationAiData }>> {
    try {
        return { ok: true, aiData: await loadOrganizationAiData(await requireOrganizationContext()) }
    } catch (err) {
        return refused(err)
    }
}

export async function saveOrganizationAiDataAction(aiData: OrganizationAiData): Promise<Result<{ aiData: OrganizationAiData }>> {
    try {
        const ctx = await requireActiveOrganization('owner')
        return { ok: true, aiData: await saveOrganizationAiData(ctx, organizationAiDataSchema.parse(aiData)) }
    } catch (err) {
        return refused(err)
    }
}

export async function loadWorkspaceAiDataAction(workspaceId: number): Promise<Result<{ aiData: WorkspaceAiDataOfOrganization }>> {
    try {
        return { ok: true, aiData: await loadWorkspaceAiDataFor(await requireOrganizationContext(), workspaceIdSchema.parse(workspaceId)) }
    } catch (err) {
        return refused(err)
    }
}

// `null` puts the workspace back on the organization's default.
export async function saveWorkspaceAiDataAction(workspaceId: number, settings: AiDataSettings | null): Promise<Result<{ aiData: WorkspaceAiDataOfOrganization }>> {
    try {
        const ctx = await requireActiveOrganization()
        return { ok: true, aiData: await saveWorkspaceAiDataFor(ctx, workspaceIdSchema.parse(workspaceId), aiDataSchema.nullable().parse(settings)) }
    } catch (err) {
        return refused(err)
    }
}
