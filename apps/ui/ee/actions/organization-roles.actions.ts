'use server'

import { organizationRoleTemplateInputSchema, type OrganizationRoleTemplateInput } from '@rerun/contracts'
import { z } from 'zod'

import { workspaceIdSchema } from '@/ee/lib/organizations/client-ids'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { giveOrganizationRole, loadConsoleRoles, makeOrganizationPersonMember, type ConsoleRoles } from '@/ee/services/organization-people.service'
import { createOrganizationRole, deleteOrganizationRole, updateOrganizationRole } from '@/ee/services/organization-roles.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const idSchema = z.guid()

export async function listOrganizationRolesAction(): Promise<Result<ConsoleRoles>> {
    try {
        return { ok: true, ...(await loadConsoleRoles(await requireOrganizationContext())) }
    } catch (err) {
        return refused(err)
    }
}

export async function createOrganizationRoleAction(input: OrganizationRoleTemplateInput): Promise<Result<{ roleId: string }>> {
    try {
        const { id } = await createOrganizationRole(await requireActiveOrganization(), organizationRoleTemplateInputSchema.parse(input))
        return { ok: true, roleId: id }
    } catch (err) {
        return refused(err)
    }
}

// Name, permissions and reach together: every workspace the role reaches holds the new version at once.
export async function updateOrganizationRoleAction(roleId: string, input: OrganizationRoleTemplateInput): Promise<Result> {
    try {
        await updateOrganizationRole(await requireActiveOrganization(), idSchema.parse(roleId), organizationRoleTemplateInputSchema.parse(input))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteOrganizationRoleAction(roleId: string): Promise<Result> {
    try {
        await deleteOrganizationRole(await requireActiveOrganization(), idSchema.parse(roleId))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

export async function giveOrganizationRoleAction(workspaceId: number, userId: string, roleId: string): Promise<Result> {
    try {
        return await giveOrganizationRole(await requireActiveOrganization(), workspaceIdSchema.parse(workspaceId), idSchema.parse(userId), idSchema.parse(roleId))
    } catch (err) {
        return refused(err)
    }
}

// Back to Member, the role everyone starts from.
export async function resetOrganizationPersonRoleAction(workspaceId: number, userId: string): Promise<Result> {
    try {
        return await makeOrganizationPersonMember(await requireActiveOrganization(), workspaceIdSchema.parse(workspaceId), idSchema.parse(userId))
    } catch (err) {
        return refused(err)
    }
}
