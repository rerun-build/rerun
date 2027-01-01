import 'server-only'

import { expertListingOf } from '@/ee/lib/organizations/expert-profile'
import type { OrganizationSetup } from '@/ee/lib/organizations/setup'
import { readWaitingClient } from '@/ee/services/organization-activation.service'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { loadOrganizationExpert } from '@/ee/services/organization-expert.service'
import type { OrganizationWorkspaceSummary } from '@/ee/services/organization-workspaces.service'
import { organizationRootDomain } from '@/lib/brand/root-domain'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

export async function loadOrganizationSetup(ctx: OrganizationContext, workspaces: readonly Pick<OrganizationWorkspaceSummary, 'id' | 'name'>[]): Promise<OrganizationSetup> {
    const [domain, client, expert] = await Promise.all([readDomainStep(ctx), readClientStep(ctx, workspaces), loadOrganizationExpert(ctx)])
    return { brand: !!ctx.organization.icon_url, domain, client, expert: { listing: expertListingOf(expert), started: expert.slug !== null, coverUrl: expert.coverUrl } }
}

async function readDomainStep({ supabase, organization }: OrganizationContext): Promise<OrganizationSetup['domain']> {
    if (!organizationRootDomain()) return null
    const [domains, step] = await Promise.all([
        selectMany(supabase, 'organization_domains', ['status'] as const, { organization_id: organization.id, kind: 'app' }),
        selectMaybeSingle(supabase, 'organizations', ['domain_step_skipped_at'] as const, { id: organization.id }),
    ])
    const error = domains.error ?? step.error
    if (error) throw new Error(`Could not read the domain step of organization ${organization.id}: ${error.message}`)
    if (domains.data?.some(domain => domain.status === 'active')) return 'live'
    if (domains.data?.length) return 'waiting'
    return step.data?.domain_step_skipped_at ? 'skipped' : 'none'
}

async function readClientStep({ supabase, organization }: OrganizationContext, workspaces: readonly Pick<OrganizationWorkspaceSummary, 'id' | 'name'>[]): Promise<OrganizationSetup['client']> {
    if (workspaces[0]) return { state: 'live', name: workspaces[0].name ?? '', workspaceId: workspaces[0].id }
    const waiting = await readWaitingClient(supabase, organization.id)
    return waiting ? { state: 'waiting', name: waiting.client.name } : { state: 'none' }
}
