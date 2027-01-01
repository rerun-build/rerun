'use server'

import { aiLevelsInputSchema, aiProfileNameSchema, createModelKeySchema, updateModelKeySchema, type AiLevelInput, type AiProfile, type CreateModelKey, type OrganizationModelKey, type UpdateModelKey } from '@rerun/contracts'
import { z } from 'zod'

import { clientIdsSchema } from '@/ee/lib/organizations/client-ids'
import { assignAiProfile, createAiProfile, deleteAiProfile, loadAiModelsPage, updateAiProfile, type AiModelsPage, type AiProfileChange } from '@/ee/services/organization-ai-profiles.service'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { createModelKey, deleteModelKey, updateModelKey } from '@/ee/services/organization-model-keys.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const idSchema = z.guid()
const profileSchema = z.object({ name: aiProfileNameSchema, levels: aiLevelsInputSchema })
const changeSchema = z.object({ name: aiProfileNameSchema.optional(), levels: aiLevelsInputSchema.optional(), isDefault: z.literal(true).optional() })

export async function loadAiModelsAction(): Promise<Result<AiModelsPage>> {
    try {
        return { ok: true, ...(await loadAiModelsPage(await requireOrganizationContext())) }
    } catch (err) {
        return refused(err)
    }
}

// What a client runs on and who pays for it: owners only, like the keys.
export async function createAiProfileAction(profile: { name: string; levels: AiLevelInput[] }): Promise<Result<{ profile: AiProfile }>> {
    try {
        return { ok: true, profile: await createAiProfile(await requireActiveOrganization('owner'), profileSchema.parse(profile)) }
    } catch (err) {
        return refused(err)
    }
}

export async function updateAiProfileAction(profileId: string, change: AiProfileChange): Promise<Result<{ profile: AiProfile }>> {
    try {
        return { ok: true, profile: await updateAiProfile(await requireActiveOrganization('owner'), idSchema.parse(profileId), changeSchema.parse(change)) }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteAiProfileAction(profileId: string): Promise<Result> {
    try {
        await deleteAiProfile(await requireActiveOrganization('owner'), idSchema.parse(profileId))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

// Those clients leave the profile, or the models and the key of their own, they were on.
export async function assignAiProfileAction(profileId: string, workspaceIds: number[]): Promise<Result<{ profile: AiProfile }>> {
    try {
        return { ok: true, profile: await assignAiProfile(await requireActiveOrganization('owner'), idSchema.parse(profileId), clientIdsSchema.parse(workspaceIds)) }
    } catch (err) {
        return refused(err)
    }
}

export async function createModelKeyAction(input: CreateModelKey): Promise<Result<{ key: OrganizationModelKey }>> {
    try {
        return { ok: true, key: await createModelKey(await requireActiveOrganization('owner'), createModelKeySchema.parse(input)) }
    } catch (err) {
        return refused(err)
    }
}

export async function updateModelKeyAction(keyId: string, change: UpdateModelKey): Promise<Result<{ key: OrganizationModelKey }>> {
    try {
        return { ok: true, key: await updateModelKey(await requireActiveOrganization('owner'), idSchema.parse(keyId), updateModelKeySchema.parse(change)) }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteModelKeyAction(keyId: string): Promise<Result> {
    try {
        await deleteModelKey(await requireActiveOrganization('owner'), idSchema.parse(keyId))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}
