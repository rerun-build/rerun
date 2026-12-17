'use server'

import { organizationRoleTemplateInputSchema, type OrganizationRoleTemplateInput } from '@rerun/contracts'
import { z } from 'zod'

import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { createOrganizationRole, deleteOrganizationRole, loadConsoleRoles, updateOrganizationRole, type ConsoleRoles } from '@/ee/services/organization-roles.service'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const roleIdSchema = z.guid()

export async function listOrganizationRolesAction(): Promise<Result<ConsoleRoles>> {
    try {
        return { ok: true, ...(await loadConsoleRoles(await requireOrganizationContext())) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function createOrganizationRoleAction(input: OrganizationRoleTemplateInput): Promise<Result> {
    try {
        await createOrganizationRole(await requireActiveOrganization(), organizationRoleTemplateInputSchema.parse(input))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// Name, permissions and reach together: every workspace the role reaches holds the new version at once.
export async function updateOrganizationRoleAction(roleId: string, input: OrganizationRoleTemplateInput): Promise<Result> {
    try {
        await updateOrganizationRole(await requireActiveOrganization(), roleIdSchema.parse(roleId), organizationRoleTemplateInputSchema.parse(input))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function deleteOrganizationRoleAction(roleId: string): Promise<Result> {
    try {
        await deleteOrganizationRole(await requireActiveOrganization(), roleIdSchema.parse(roleId))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}
