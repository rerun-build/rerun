import { OnboardingHeading, OnboardingPage, OnboardingStepLayout } from '@/components/onboarding/OnboardingPage'
import { LazyShowcase } from '@/components/onboarding/panels/LazyPanels'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { readSettledUser } from '@/lib/auth/two-step/gate'
import { getBrand } from '@/lib/brand/server'
import { authorizationRedirect, readAuthorizeRequest } from '@/lib/mcp/oauth-server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { createClient } from '@/supabase/server'
import { selectMany } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { getTranslations } from 'next-intl/server'

import { OrganizationMcpConsent, type ConsentOrganization } from './OrganizationMcpConsent'

// The authorization endpoint of the organization MCP (lib/mcp/oauth-server.ts): the person picks an
// organization they own and the access the client gets. On an agency's own host, only that one.
export default async function OrganizationMcpAuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const query = new URLSearchParams()
    for (const [name, value] of Object.entries(await searchParams)) if (typeof value === 'string') query.set(name, value)
    const read = readAuthorizeRequest(query)
    if (!read.ok) {
        const t = await getTranslations('auth.mcpConsent')
        return (
            <OnboardingPage stepKey="invalid" panel={<LazyShowcase />}>
                <OnboardingStepLayout heading={<OnboardingHeading title={t('invalidTitle')} subtitle={t('invalidBody')} />} />
            </OnboardingPage>
        )
    }
    const { request } = read

    const settled = await readSettledUser(await createClient())
    const user = settled && !settled.is_anonymous ? settled : null
    const organizations = user ? await ownedOrganizations(user.id) : []

    return (
        <OrganizationMcpConsent
            authorization={{ clientId: request.clientId, redirectUri: request.redirectUri, state: request.state, codeChallenge: request.codeChallenge }}
            client={request.client.name}
            host={new URL(request.redirectUri).host || request.redirectUri}
            denyUrl={authorizationRedirect(request, { error: 'access_denied', error_description: 'The person cancelled the connection.' })}
            account={user ? (accountLabel(user.email) ?? user.phone ?? '') : null}
            organizations={organizations}
        />
    )
}

// Only an owner creates a key of the organization. A suspended one is shown, refused, after the others.
async function ownedOrganizations(userId: string): Promise<ConsentOrganization[]> {
    if (!ORGANIZATIONS_ENABLED) return []
    const supabase = createServiceRoleClient()
    const { organizationId } = await getBrand()
    const { data: memberships, error } = await selectMany(supabase, 'organization_members', ['organization_id'] as const, { user_id: userId, role: 'owner', ...(organizationId ? { organization_id: organizationId } : {}) })
    if (error) throw error
    const ids = (memberships ?? []).map(membership => membership.organization_id)
    if (ids.length === 0) return []
    const { data } = await selectMany(supabase, 'organizations', ['id', 'name', 'status'] as const, { id: ids })
    return (data ?? []).map(organization => ({ id: organization.id, name: organization.name, active: organization.status === 'active' })).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
}
