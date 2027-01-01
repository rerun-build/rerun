'use server'

import { accessProfileNameSchema, workspaceSettingsSchema, type AccessProfile, type WorkspaceSettings } from '@rerun/contracts'
import { z } from 'zod'

import { clientIdsSchema } from '@/ee/lib/organizations/client-ids'
import { assignAccessProfile, createAccessProfile, deleteAccessProfile, listConsoleAccess, updateAccessProfile, type AccessProfileChange, type ConsoleAccess } from '@/ee/services/organization-access-profiles.service'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const profileIdSchema = z.guid()
const profileSchema = z.object({ name: accessProfileNameSchema, settings: workspaceSettingsSchema })
const changeSchema = z.object({ name: accessProfileNameSchema.optional(), settings: workspaceSettingsSchema.optional(), isDefault: z.literal(true).optional() })

export async function listAccessProfilesAction(): Promise<Result<ConsoleAccess>> {
    try {
        return { ok: true, ...(await listConsoleAccess(await requireOrganizationContext())) }
    } catch (err) {
        return refused(err)
    }
}

export async function createAccessProfileAction(profile: { name: string; settings: WorkspaceSettings }): Promise<Result<{ profile: AccessProfile }>> {
    try {
        return { ok: true, profile: await createAccessProfile(await requireActiveOrganization(), profileSchema.parse(profile)) }
    } catch (err) {
        return refused(err)
    }
}

export async function updateAccessProfileAction(profileId: string, change: AccessProfileChange): Promise<Result<{ profile: AccessProfile }>> {
    try {
        return { ok: true, profile: await updateAccessProfile(await requireActiveOrganization(), profileIdSchema.parse(profileId), changeSchema.parse(change)) }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteAccessProfileAction(profileId: string): Promise<Result> {
    try {
        await deleteAccessProfile(await requireActiveOrganization(), profileIdSchema.parse(profileId))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

// Those clients leave the profile, or the settings of their own, they were on.
export async function assignAccessProfileAction(profileId: string, workspaceIds: number[]): Promise<Result<{ profile: AccessProfile }>> {
    try {
        return { ok: true, profile: await assignAccessProfile(await requireActiveOrganization(), profileIdSchema.parse(profileId), clientIdsSchema.parse(workspaceIds)) }
    } catch (err) {
        return refused(err)
    }
}
