import { mobileApi, type AgentConversationsOverview, type BoardAgent, type Box, type CoworkerAddressAvailability, type CreateCoworkerInput, type CreatedCoworker, type LibraryTemplateSummary, type TeamActivities, type TemplateInstallOutcome } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchBoardAgents(caller: Caller): Promise<BoardAgent[]> {
    return hub(mobileApi.listAgents, caller)
}

async function fetchConversationsOverview(caller: Caller): Promise<AgentConversationsOverview> {
    return hub(mobileApi.getConversationsOverview, caller)
}

// What each coworker at work is doing right now, General and threads alike.
export async function fetchTeamActivities(caller: Caller): Promise<TeamActivities> {
    return hub(mobileApi.listTeamActivities, caller)
}

export async function fetchBoxes(caller: Caller): Promise<Box[]> {
    return hub(mobileApi.listBoxes, caller)
}

// The Home in one read: its coworkers, the latest conversation of each, and the Boxes they sit in.
export type BoardRead = { agents: BoardAgent[]; overview: AgentConversationsOverview; boxes: Box[] }

export async function fetchBoard(caller: Caller): Promise<BoardRead> {
    const [agents, overview, boxes] = await Promise.all([fetchBoardAgents(caller), fetchConversationsOverview(caller), fetchBoxes(caller)])
    return { agents, overview, boxes }
}

export async function createCoworker(caller: Caller, input: CreateCoworkerInput): Promise<CreatedCoworker> {
    return hub(mobileApi.createAgent, { ...caller, body: input })
}

// Without `localPart`, only the domain a new coworker's address is on (null: the install sends no mail).
export async function checkCoworkerAddress(caller: Caller, localPart?: string, spaceId?: string | null): Promise<CoworkerAddressAvailability> {
    return hub(mobileApi.checkCoworkerAddress, { ...caller, query: { ...(localPart && { localPart }), ...(spaceId && { spaceId }) } })
}

export async function createBox(caller: Caller, name: string): Promise<Box> {
    return hub(mobileApi.createBox, { ...caller, body: { name } })
}

export async function fetchTemplates(caller: Caller): Promise<LibraryTemplateSummary[]> {
    return hub(mobileApi.listTemplates, caller)
}

export async function installTemplate(caller: Caller, slug: string, spaceId: string): Promise<TemplateInstallOutcome> {
    return hub(mobileApi.installTemplate, { ...caller, params: { slug }, body: { spaceId } })
}
