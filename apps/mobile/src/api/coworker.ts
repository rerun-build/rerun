import { mobileApi, type CoworkerEmailView, type CoworkerFiles, type CoworkerMailLevel, type CoworkerTable, type CoworkerLook, type InstalledServiceView, type MentionMember, type RoutineDetail, type RoutineKind, type RoutineRun, type RoutineView, type SkillSummary, type UpdateRoutineInput } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function renameCoworker(caller: Caller, agentId: string, name: string): Promise<void> {
    await hub(mobileApi.renameAgent, { ...caller, params: { id: agentId }, body: { name } })
}

// The look as it is saved, which the board adapts to older builds: the editor starts from this one.
export async function fetchSavedCoworkerLook(caller: Caller, agentId: string): Promise<CoworkerLook | null> {
    return (await hub(mobileApi.getAgentLook, { ...caller, params: { id: agentId } })).look
}

// Null gives it back the look hashed from its id.
export async function setCoworkerLook(caller: Caller, agentId: string, look: CoworkerLook | null): Promise<void> {
    await hub(mobileApi.renameAgent, { ...caller, params: { id: agentId }, body: { look } })
}

export async function deleteCoworker(caller: Caller, agentId: string): Promise<void> {
    await hub(mobileApi.deleteAgent, { ...caller, params: { id: agentId } })
}

export async function clearCoworkerErrors(caller: Caller, agentId: string): Promise<void> {
    await hub(mobileApi.clearCoworkerErrors, { ...caller, params: { id: agentId } })
}

export async function fetchCoworkerEmail(caller: Caller, agentId: string): Promise<CoworkerEmailView> {
    return hub(mobileApi.getAgentEmail, { ...caller, params: { id: agentId } })
}

export async function setCoworkerMailLevel(caller: Caller, agentId: string, level: CoworkerMailLevel): Promise<CoworkerEmailView> {
    return hub(mobileApi.updateAgentEmailLevel, { ...caller, params: { id: agentId }, body: { level } })
}

// A fresh address in place of the coworker's: the old one reaches nobody from then on.
export async function renewCoworkerEmail(caller: Caller, agentId: string): Promise<CoworkerEmailView> {
    return hub(mobileApi.newAgentEmailAddress, { ...caller, params: { id: agentId } })
}

export async function fetchCoworkerFiles(caller: Caller, agentId: string): Promise<CoworkerFiles> {
    return hub(mobileApi.listAgentFiles, { ...caller, params: { id: agentId } })
}

export async function fetchCoworkerTable(caller: Caller, agentId: string, table: string, scope: CoworkerTable['scope']): Promise<CoworkerTable> {
    return hub(mobileApi.readAgentTable, { ...caller, params: { id: agentId, table }, query: { scope } })
}

export async function fetchInstalledServices(caller: Caller, agentId: string): Promise<InstalledServiceView[]> {
    return hub(mobileApi.listAgentServices, { ...caller, params: { id: agentId } })
}

export async function fetchRoutines(caller: Caller, agentId: string): Promise<RoutineView[]> {
    return (await hub(mobileApi.listAgentRoutines, { ...caller, params: { id: agentId } })).routines
}

export async function fetchCoworkerSkills(caller: Caller, agentId: string): Promise<SkillSummary[]> {
    return (await hub(mobileApi.listAgentSkills, { ...caller, params: { id: agentId } })).skills
}

export async function fetchMentionMembers(caller: Caller, agentId: string): Promise<MentionMember[]> {
    return hub(mobileApi.listMentionMembers, { ...caller, params: { id: agentId } })
}

export async function fetchRoutine(caller: Caller, agentId: string, kind: RoutineKind, slug: string): Promise<RoutineDetail> {
    return hub(mobileApi.getAgentRoutine, { ...caller, params: { id: agentId, kind, slug } })
}

export async function updateRoutine(caller: Caller, agentId: string, kind: RoutineKind, slug: string, change: UpdateRoutineInput): Promise<void> {
    await hub(mobileApi.setAgentRoutineEnabled, { ...caller, params: { id: agentId, kind, slug }, body: change })
}

export async function deleteRoutine(caller: Caller, agentId: string, kind: RoutineKind, slug: string): Promise<void> {
    await hub(mobileApi.deleteAgentRoutine, { ...caller, params: { id: agentId, kind, slug } })
}

// Only a scheduled task runs on demand: a trigger fires on its webhook.
export async function runRoutine(caller: Caller, agentId: string, slug: string): Promise<RoutineRun> {
    return hub(mobileApi.runAgentRoutine, { ...caller, params: { id: agentId, kind: 'schedule', slug } })
}
