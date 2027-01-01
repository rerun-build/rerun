import 'server-only'
import { isWhiteLabel } from '@rerun/contracts'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'

import { resolveMemberIdentities } from '@/app/api/_services/members.service'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'
import { requireOrganizationContext, type OrganizationContext } from '@/ee/services/organization-context.service'
import { loadOrganizationOverview, type OrganizationOverview } from '@/ee/services/organization-overview.service'
import { loadOrganizationWorkspace, type OrganizationWorkspaceDetail } from '@/ee/services/organization-workspaces.service'
import { appOriginOf, getAppOrigin } from '@/lib/app-origin'
import { displayNameOf, readProfile } from '@/lib/auth/user-profile'
import { realEmail } from '@/lib/auth/placeholder-email'
import { hostOrganizationId } from '@/lib/brand/request-site'
import { getBrand } from '@/lib/brand/server'
import { routes } from '@/lib/routes'
import { selectCount, selectMany, selectManyWithJoins } from '@/supabase/supabase-helpers'
import { getSessionIdentity } from '@/supabase/session/getServerSession'
import type { ConsoleViewer } from '@/ee/components/organization/ConsoleProvider'

async function orNotFound<Answer>(reading: Promise<Answer>): Promise<Answer> {
    try {
        return await reading
    } catch (err) {
        if (err instanceof UnauthenticatedError) redirect(`${routes.auth}?next=${encodeURIComponent(CONSOLE_HOME)}`)
        if (err instanceof AuthorizationError) notFound()
        throw err
    }
}

// Read once for the layout, the page and its title. Whoever is not in the team of an organization gets
// the answer of an address that does not exist.
export const openConsole = cache((): Promise<OrganizationContext> => orNotFound(requireOrganizationContext()))

const WORKSPACE_ID = /^[1-9]\d{0,14}$/

export const openConsoleWorkspace = cache(async (id: string): Promise<OrganizationWorkspaceDetail> => {
    const ctx = await openConsole()
    if (!WORKSPACE_ID.test(id)) notFound()
    return orNotFound(loadOrganizationWorkspace(ctx, Number(id)))
})

export const openConsoleOverview = cache(async (): Promise<OrganizationOverview> => loadOrganizationOverview(await openConsole()))

const OWN_WORKSPACE = { workspace: { table: 'workspaces', foreignKey: 'workspaces!workspace_members_workspace_id_fkey', columns: ['id', 'name', 'icon_url', 'organization_id'] } } as const

export async function openConsoleViewer(): Promise<ConsoleViewer> {
    const [identity, { supabase, userId }, hostedBy, brand] = await Promise.all([getSessionIdentity(), openConsole(), hostOrganizationId(), getBrand()])
    const [{ data: memberships, error: unread }, { data: owned, error: uncounted }] = await Promise.all([
        selectManyWithJoins(supabase, 'workspace_members', ['workspace_id'] as const, OWN_WORKSPACE, { user_id: userId, organization_staff: false }, { column: 'created_at' }, 1),
        selectCount(supabase, 'organization_members', { user_id: userId, role: 'owner' }),
    ])
    if (unread) console.error('[organizations] the own workspace of a console viewer could not be read', userId, unread)
    if (uncounted) console.error('[organizations] the organizations of a console viewer could not be counted', userId, uncounted)
    const own = memberships?.[0]?.workspace
    const openedHere = hostedBy === (own?.organization_id ?? null)
    return {
        ...(identity ? { name: displayNameOf(identity), email: realEmail(identity.email), photo: readProfile(identity).avatarUrl } : { name: null, email: null, photo: null }),
        workspace: own ? { id: own.id, name: own.name, iconUrl: own.icon_url } : null,
        ...(openedHere ? {} : { appOrigin: own ? await appOriginOf(own.id) : await getAppOrigin() }),
        opensOrganization: owned === 0 && !isWhiteLabel(brand),
    }
}

// Who a Member is sent to for what an Admin alone may do: the first Admin of the team. Null for an Admin.
export async function openConsoleAdminName(): Promise<string | null> {
    const { supabase, organization, role } = await openConsole()
    if (role === 'owner') return null
    const { data } = await selectMany(supabase, 'organization_members', ['user_id'] as const, { organization_id: organization.id, role: 'owner' }, { column: 'created_at' }, 1)
    if (!data?.[0]) return null
    const admin = (await resolveMemberIdentities(supabase, [data[0].user_id])).get(data[0].user_id)
    return admin?.name ?? admin?.email ?? null
}
