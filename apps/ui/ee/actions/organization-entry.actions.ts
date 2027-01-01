'use server'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireOrganizationContext } from '@/ee/services/organization-context.service'

export type OrganizationEntry = { name: string; iconUrl: string | null }

// The organization whose console the app offers its reader, null for whoever is in no team.
export async function organizationEntryAction(): Promise<OrganizationEntry | null> {
    try {
        const { organization } = await requireOrganizationContext()
        return { name: organization.name, iconUrl: organization.icon_url }
    } catch (err) {
        if (!(err instanceof AuthorizationError)) console.error('[organizations] could not read whether the caller is in a team', err)
        return null
    }
}
