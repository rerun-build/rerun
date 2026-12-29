import 'server-only'

import { coworkerDomainOffer } from '@rerun/cloud/billing'
import { readWorkspaceCoworkerDomain, type WorkspaceCoworkerDomain } from '@rerun/cloud/coworker-domain.server'
import { agentAddress, type AddressedCoworker, type CoworkerDomainView } from '@rerun/contracts'

import { ensureCoworkerAddress, splitAddress } from '@/lib/email/coworker-address'
import { coworkerEmailDomain } from '@/lib/email/sender'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

// The Email page of Settings: the shared domain the addresses are on without one of the workspace's
// own, that one and where it stands, and every coworker's address.
export type CoworkerDomainPage = { sharedDomain: string; domain: WorkspaceCoworkerDomain | null; coworkers: AddressedCoworker[] }

type PageWorkspace = { id: number; plan: string | null; subscription_status: string | null; organization_id: string | null }

const AGENT_COLUMNS = ['id', 'kind', 'name', 'email_local_part', 'created_at'] as const

// The Chief of Staff first, then the coworkers in the order they came. One without an address yet is
// given it, as anywhere else it is read.
async function addressedCoworkers(workspaceId: number): Promise<AddressedCoworker[]> {
    const supabase = createServiceRoleClient()
    const { data, error } = await selectAll(supabase, 'agents', AGENT_COLUMNS, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    if (error) throw new Error(`Could not read the coworkers of workspace ${workspaceId}: ${error.message}`)
    const agents = [...data].sort((a, b) => Number(b.kind === 'foreman') - Number(a.kind === 'foreman'))
    const addressed = await Promise.all(
        agents.map(async agent => {
            const localPart = agent.email_local_part ?? splitAddress((await ensureCoworkerAddress(supabase, agent.id))?.address ?? '')?.localPart
            return localPart ? [{ agentId: agentAddress(agent), name: agent.name, localPart }] : []
        }),
    )
    return addressed.flat()
}

// Refused where no workspace has a domain of its own: an organization's, an install that gives its
// coworkers no address or puts them all on its own domain.
export async function readCoworkerDomainPage(workspace: PageWorkspace): Promise<CoworkerDomainPage> {
    const sharedDomain = coworkerEmailDomain()
    if (!sharedDomain || coworkerDomainOffer(workspace) === 'none') throw new AppError('emailDomainsUnavailable')
    const [domain, coworkers] = await Promise.all([readWorkspaceCoworkerDomain(workspace.id), addressedCoworkers(workspace.id)])
    return { sharedDomain, domain, coworkers }
}

// What the mobile app shows of it: each address as it is today.
export function coworkerDomainView({ sharedDomain, domain, coworkers }: CoworkerDomainPage): CoworkerDomainView {
    const current = domain?.status === 'verified' ? domain.domain : sharedDomain
    return {
        sharedDomain,
        domain: domain && { domain: domain.domain, status: domain.status, problem: domain.problem },
        coworkers: coworkers.map(({ agentId, name, localPart }) => ({ agentId, name, address: `${localPart}@${current}` })),
    }
}
