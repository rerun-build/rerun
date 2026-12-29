import {
    brainFilesMetaListSchema,
    brainPageResponseSchema,
    brainPagesListSchema,
    brainProposalCountSchema,
    brainProposalResponseSchema,
    brainProposalsListSchema,
    brainRevisionContentSchema,
    brainSearchResultSchema,
    brainSeedResultSchema,
    brainSkillRevisionContentSchema,
    brainSkillRevisionsListSchema,
    brainSkillSchema,
    brainSkillsListSchema,
    type BrainFileMeta,
    type BrainFilesMetaWrite,
    type BrainItemMetaPatch,
    type BrainPageAccess,
    type BrainPage,
    type BrainPageSummary,
    type BrainPageWrite,
    type BrainProposal,
    type BrainProposalAccept,
    type BrainProposalStatus,
    type BrainRevision,
    type BrainSearchResult,
    type BrainSeedPage,
    type BrainSeedResult,
    type BrainSkill,
    type BrainSkillAudience,
    type BrainSkillCreate,
    type BrainSkillRevision,
    type BrainSkillRevisionContent,
    type BrainSkillEngineUpdate,
} from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { authHeaders, fetchEngine, request } from './http'

// Workspace-wide pages on the box. The engine has no notion of users, so every write names its
// author (`user:<id>`) for the history.

export type BrainPageDetail = { page: BrainPage; revisions: BrainRevision[] }

const pagePath = (slug: string) => `/brain/pages/${encodeURIComponent(slug)}`
const skillPath = (slug: string) => `/brain/skills/${encodeURIComponent(slug)}`

export async function listBrainPages(conn: EngineConnection): Promise<BrainPageSummary[]> {
    return request(conn, '/brain/pages', { method: 'GET' }, d => brainPagesListSchema.parse(d).pages)
}

export async function searchBrain(conn: EngineConnection, params: { query: string; limit: number; tags: string[]; spaceId?: string }): Promise<BrainSearchResult> {
    const qs = new URLSearchParams({ q: params.query, limit: String(params.limit) })
    if (params.tags.length > 0) qs.set('tags', params.tags.join(','))
    if (params.spaceId) qs.set('spaceId', params.spaceId)
    return request(conn, `/brain/search?${qs.toString()}`, { method: 'GET' }, d => brainSearchResultSchema.parse(d))
}

// The pages the connection's reader may read, as one ZIP: the raw Response, so a route streams it on.
export async function fetchBrainExport(conn: EngineConnection, signal?: AbortSignal): Promise<Response> {
    return fetchEngine(`${conn.baseUrl}/brain/export`, { method: 'GET', headers: authHeaders(conn), signal })
}

export async function readBrainPage(conn: EngineConnection, slug: string): Promise<BrainPageDetail> {
    return request(conn, pagePath(slug), { method: 'GET' }, d => brainPageResponseSchema.parse(d))
}

export async function writeBrainPage(conn: EngineConnection, slug: string, body: BrainPageWrite): Promise<BrainPageDetail> {
    return request(conn, pagePath(slug), { method: 'PUT', body: JSON.stringify(body) }, d => brainPageResponseSchema.parse(d))
}

export async function setBrainPageMeta(conn: EngineConnection, slug: string, patch: BrainItemMetaPatch): Promise<BrainPageDetail> {
    return request(conn, `${pagePath(slug)}/meta`, { method: 'PATCH', body: JSON.stringify(patch) }, d => brainPageResponseSchema.parse(d))
}

// Who reads the page. Coworkers are engine agent ids, members the hub's user ids, Boxes its space ids.
export async function setBrainPageAccess(conn: EngineConnection, slug: string, access: BrainPageAccess): Promise<BrainPageDetail> {
    return request(conn, `${pagePath(slug)}/access`, { method: 'PUT', body: JSON.stringify({ access }) }, d => brainPageResponseSchema.parse(d))
}

export async function deleteBrainPage(conn: EngineConnection, slug: string): Promise<void> {
    await request(conn, pagePath(slug), { method: 'DELETE' }, () => undefined)
}

export async function readBrainRevision(conn: EngineConnection, slug: string, revisionId: string): Promise<{ revision: BrainRevision; content: string }> {
    return request(conn, `${pagePath(slug)}/revisions/${encodeURIComponent(revisionId)}`, { method: 'GET' }, d => brainRevisionContentSchema.parse(d))
}

export async function revertBrainPage(conn: EngineConnection, slug: string, revisionId: string, author: string, expectedHash?: string): Promise<BrainPageDetail> {
    return request(conn, `${pagePath(slug)}/revert/${encodeURIComponent(revisionId)}`, { method: 'POST', body: JSON.stringify({ author, expectedHash }) }, d => brainPageResponseSchema.parse(d))
}

export async function confirmBrainSections(conn: EngineConnection, slug: string, headings: string[] | null): Promise<BrainPageDetail> {
    return request(conn, `${pagePath(slug)}/confirm`, { method: 'POST', body: JSON.stringify({ headings }) }, d => brainPageResponseSchema.parse(d))
}

// The skills of the Brain, each used by its audience. A box that predates them answers 404.
export async function listBrainSkills(conn: EngineConnection): Promise<BrainSkill[]> {
    return request(conn, '/brain/skills', { method: 'GET' }, d => brainSkillsListSchema.parse(d).skills)
}

export async function readBrainSkill(conn: EngineConnection, slug: string): Promise<BrainSkill> {
    return request(conn, skillPath(slug), { method: 'GET' }, d => brainSkillSchema.parse(d))
}

export async function createBrainSkill(conn: EngineConnection, input: BrainSkillCreate): Promise<BrainSkill> {
    return request(conn, '/brain/skills', { method: 'POST', body: JSON.stringify(input) }, d => brainSkillSchema.parse(d))
}

export async function updateBrainSkill(conn: EngineConnection, slug: string, patch: BrainSkillEngineUpdate): Promise<BrainSkill> {
    return request(conn, skillPath(slug), { method: 'PATCH', body: JSON.stringify(patch) }, d => brainSkillSchema.parse(d))
}

export async function deleteBrainSkill(conn: EngineConnection, slug: string): Promise<void> {
    await request(conn, skillPath(slug), { method: 'DELETE' }, () => null)
}

// Moves the coworker's own skill into the Brain: it leaves the coworker's folder. Without an audience
// it goes to the whole workspace; one is only sent to a box that has the capability.
export async function shareSkillToBrain(conn: EngineConnection, engineAgentId: string, slug: string, author: string, audience?: BrainSkillAudience): Promise<BrainSkill> {
    return request(conn, '/brain/skills/share', { method: 'POST', body: JSON.stringify({ agentId: engineAgentId, slug, author, audience }) }, d => brainSkillSchema.parse(d))
}

// Audience ids are the engine's: engine agent ids and space ids.
export async function setBrainSkillAudience(conn: EngineConnection, slug: string, audience: BrainSkillAudience): Promise<BrainSkill> {
    return request(conn, `${skillPath(slug)}/audience`, { method: 'PUT', body: JSON.stringify({ audience }) }, d => brainSkillSchema.parse(d))
}

// Editors are engine agent ids.
export async function setBrainSkillEditors(conn: EngineConnection, slug: string, editors: string[]): Promise<BrainSkill> {
    return request(conn, `${skillPath(slug)}/editors`, { method: 'PUT', body: JSON.stringify({ editors }) }, d => brainSkillSchema.parse(d))
}

// Whether a coworker outside the audience may join the skill on its own.
export async function setBrainSkillJoinLock(conn: EngineConnection, slug: string, locked: boolean): Promise<BrainSkill> {
    return request(conn, `${skillPath(slug)}/join-lock`, { method: 'PUT', body: JSON.stringify({ locked }) }, d => brainSkillSchema.parse(d))
}

// Every version of a skill, newest first, the changes undone because they were made outside the Brain
// included.
export async function listBrainSkillRevisions(conn: EngineConnection, slug: string): Promise<BrainSkillRevision[]> {
    return request(conn, `${skillPath(slug)}/revisions`, { method: 'GET' }, d => brainSkillRevisionsListSchema.parse(d).revisions)
}

export async function readBrainSkillRevision(conn: EngineConnection, slug: string, revisionId: string): Promise<BrainSkillRevisionContent> {
    return request(conn, `${skillPath(slug)}/revisions/${encodeURIComponent(revisionId)}`, { method: 'GET' }, d => brainSkillRevisionContentSchema.parse(d))
}

export async function revertBrainSkill(conn: EngineConnection, slug: string, revisionId: string, author: string, expectedHash?: string): Promise<BrainSkill> {
    return request(conn, `${skillPath(slug)}/revert/${encodeURIComponent(revisionId)}`, { method: 'POST', body: JSON.stringify({ author, expectedHash }) }, d => brainSkillSchema.parse(d))
}

// How the Brain files the shared folder: tags, who added each file and its Box.
export async function listBrainFileMeta(conn: EngineConnection): Promise<BrainFileMeta[]> {
    return request(conn, '/brain/files/meta', { method: 'GET' }, d => brainFilesMetaListSchema.parse(d).files)
}

export async function setBrainFileMeta(conn: EngineConnection, body: BrainFilesMetaWrite): Promise<BrainFileMeta[]> {
    return request(conn, '/brain/files/meta', { method: 'PUT', body: JSON.stringify(body) }, d => brainFilesMetaListSchema.parse(d).files)
}

export async function setBrainAgentBoxes(conn: EngineConnection, boxes: Record<string, string | null>): Promise<void> {
    await request(conn, '/brain/agent-boxes', { method: 'PUT', body: JSON.stringify({ boxes }) }, () => undefined)
}

export async function listBrainProposals(conn: EngineConnection, status?: BrainProposalStatus): Promise<BrainProposal[]> {
    const qs = status ? `?status=${status}` : ''
    return request(conn, `/brain/proposals${qs}`, { method: 'GET' }, d => brainProposalsListSchema.parse(d).proposals)
}

export async function countBrainProposals(conn: EngineConnection): Promise<number> {
    return request(conn, '/brain/proposals/count', { method: 'GET' }, d => brainProposalCountSchema.parse(d).count)
}

export async function decideBrainProposal(conn: EngineConnection, proposalId: string, decision: 'accept' | 'dismiss', body: BrainProposalAccept): Promise<BrainProposal> {
    return request(conn, `/brain/proposals/${encodeURIComponent(proposalId)}/${decision}`, { method: 'POST', body: JSON.stringify(body) }, d => brainProposalResponseSchema.parse(d).proposal)
}

// Seeding runs the whole Company Lab output through one call, which embeds nothing inline but
// still writes a dozen files: a longer timeout than the default.
export async function seedBrain(conn: EngineConnection, pages: BrainSeedPage[]): Promise<BrainSeedResult> {
    return request(conn, '/brain/seed', { method: 'POST', body: JSON.stringify({ pages }), signal: AbortSignal.timeout(60_000) }, d => brainSeedResultSchema.parse(d))
}
