import { mobileApi, type AgentShareInclude, type AgentShareLink, type AgentSharePlan, type TeamShareLinkRequest } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

// « Send the coworker »: what a copy of it would carry, then the link that hands it to one person.
export async function planCoworkerCopy(caller: Caller, agentId: string): Promise<AgentSharePlan> {
    return hub(mobileApi.planCoworkerCopy, { ...caller, params: { id: agentId } })
}

export async function createCoworkerCopyLink(caller: Caller, agentId: string, include: AgentShareInclude): Promise<AgentShareLink> {
    return hub(mobileApi.createCoworkerCopyLink, { ...caller, params: { id: agentId }, body: { include } })
}

// Several coworkers behind one link.
export async function createTeamCopyLink(caller: Caller, body: TeamShareLinkRequest): Promise<AgentShareLink> {
    return hub(mobileApi.createTeamCopyLink, { ...caller, body })
}
