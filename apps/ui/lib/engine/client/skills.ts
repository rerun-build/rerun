import { engineSkillProposalSchema, engineSkillProposalsListSchema, engineSkillSchema, engineSkillsListSchema, engineSkillSummariesListSchema, type EngineConnection, type EngineModelPick, type EngineSkill, type EngineSkillFilePayload, type EngineSkillProposal, type EngineSkillSummary } from '../types'
import { buildHeaders, fetchEngine, request } from './http'

const skillPath = (agentId: string, slug: string) => `/agents/${encodeURIComponent(agentId)}/skills/${encodeURIComponent(slug)}`

export async function listSkills(conn: EngineConnection, agentId: string): Promise<EngineSkill[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/skills`, { method: 'GET' }, d => engineSkillsListSchema.parse(d).skills)
}

// Names and descriptions only. An engine that predates the summary answers with full skills, which
// the schema trims down to the same shape.
export async function listSkillSummaries(conn: EngineConnection, agentId: string): Promise<EngineSkillSummary[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/skills?summary=1`, { method: 'GET' }, d => engineSkillSummariesListSchema.parse(d).skills)
}

export async function getSkill(conn: EngineConnection, agentId: string, slug: string): Promise<EngineSkill> {
    return request(conn, skillPath(agentId, slug), { method: 'GET' }, d => engineSkillSchema.parse(d))
}

export async function createSkill(conn: EngineConnection, agentId: string, params: { name: string; description: string; body: string }): Promise<EngineSkill> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/skills`, { method: 'POST', body: JSON.stringify(params) }, d => engineSkillSchema.parse(d))
}

export type ImportSkillOptions = { name?: string; description?: string; slug?: string; overwrite?: boolean }

// The engine writes the whole skill folder in one atomic swap: either SKILL.md and every
// bundled file land, or nothing does and the existing skill is untouched. Pass `slug` to
// target an existing skill, which is how a skill gets renamed instead of duplicated.
export async function importSkill(conn: EngineConnection, agentId: string, content: string, files: EngineSkillFilePayload[] = [], options: ImportSkillOptions = {}): Promise<EngineSkill> {
    const res = await fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/skills/import`, { method: 'POST', headers: buildHeaders(conn), body: JSON.stringify({ content, files, ...options }) })
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? 'Failed to import skill')
    return engineSkillSchema.parse(data)
}

export function skillFilesBase(agentId: string, slug: string): string {
    return `${skillPath(agentId, slug)}/files`
}

export async function fetchSkillArchive(conn: EngineConnection, agentId: string, slug: string): Promise<ArrayBuffer> {
    const res = await fetchEngine(`${conn.baseUrl}${skillPath(agentId, slug)}/archive`, { method: 'GET', headers: buildHeaders(conn) })
    if (!res.ok) throw new Error(`Failed to download skill ${slug}: ${res.status}`)
    return res.arrayBuffer()
}

export async function updateSkill(conn: EngineConnection, agentId: string, slug: string, patch: { description?: string; body?: string }): Promise<EngineSkill> {
    return request(conn, skillPath(agentId, slug), { method: 'PATCH', body: JSON.stringify(patch) }, d => engineSkillSchema.parse(d))
}

export async function deleteSkill(conn: EngineConnection, agentId: string, slug: string): Promise<void> {
    await request(conn, skillPath(agentId, slug), { method: 'DELETE' }, () => null)
}

export async function listSkillProposals(conn: EngineConnection, agentId: string, sessionId: string): Promise<EngineSkillProposal[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/skill-proposals?session=${encodeURIComponent(sessionId)}`, { method: 'GET' }, d => engineSkillProposalsListSchema.parse(d).proposals)
}

// The engine answers before the writing job is done, so the caller reads the outcome by listing
// again rather than from this response.
export async function decideSkillProposal(conn: EngineConnection, agentId: string, proposalId: string, decision: 'accept' | 'dismiss', model?: EngineModelPick): Promise<EngineSkillProposal> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/skill-proposals/${encodeURIComponent(proposalId)}/${decision}`, { method: 'POST', ...(model ? { body: JSON.stringify(model) } : {}) }, d => engineSkillProposalSchema.parse((d as { proposal: unknown }).proposal))
}
