import { brainPageMarkdown, hubPath, mobileApi, type BrainItemMetaPatch, type BrainPage, type BrainPageAccess, type BrainPageSave, type BrainProposalDecision, type BrainSkillAudience } from '@rerun/contracts'
import { Directory, File, Paths } from 'expo-file-system'

import { apiErrorOf, hub, type Caller } from '@/api/client'
import { fileHeaders } from '@/api/files'
import { environment } from '@/config/environment'
import { translatorFor } from '@/i18n/translator'

export const fetchBrain = (caller: Caller) => hub(mobileApi.getBrain, caller)

export const seedBrain = (caller: Caller, website?: string) => hub(mobileApi.seedBrain, { ...caller, body: website ? { website } : {} })

export const fetchBrainPage = (caller: Caller, slug: string) => hub(mobileApi.getBrainPage, { ...caller, params: { slug } })

export const saveBrainPage = (caller: Caller, slug: string, body: BrainPageSave) => hub(mobileApi.saveBrainPage, { ...caller, params: { slug }, body })

export const deleteBrainPage = (caller: Caller, slug: string) => hub(mobileApi.deleteBrainPage, { ...caller, params: { slug } })

export const setBrainPageMeta = (caller: Caller, slug: string, body: BrainItemMetaPatch) => hub(mobileApi.setBrainPageMeta, { ...caller, params: { slug }, body })

export const setBrainPageAccess = (caller: Caller, slug: string, access: BrainPageAccess) => hub(mobileApi.setBrainPageAccess, { ...caller, params: { slug }, body: { access } })

export const fetchBrainAccessDirectory = (caller: Caller) => hub(mobileApi.getBrainAccessDirectory, caller)

export const confirmBrainSections = (caller: Caller, slug: string, headings: string[] | null) => hub(mobileApi.confirmBrainSections, { ...caller, params: { slug }, body: { headings } })

export const fetchBrainRevision = (caller: Caller, slug: string, revisionId: string) => hub(mobileApi.getBrainRevision, { ...caller, params: { slug, revisionId } })

export const restoreBrainRevision = (caller: Caller, slug: string, revisionId: string) => hub(mobileApi.revertBrainPage, { ...caller, params: { slug }, body: { revisionId } })

export const fetchBrainProposals = async (caller: Caller) => (await hub(mobileApi.listBrainProposals, caller)).proposals

export const decideBrainProposal = async (caller: Caller, id: string, body: BrainProposalDecision) => (await hub(mobileApi.decideBrainProposal, { ...caller, params: { id }, body })).proposal

export const fetchBrainPublished = async (caller: Caller) => (await hub(mobileApi.listBrainPublished, caller)).links

export const fetchBrainSkills = (caller: Caller) => hub(mobileApi.listBrainSkills, caller)

export const createBrainSkill = async (caller: Caller, body: { name: string; description: string; body: string }) => (await hub(mobileApi.createBrainSkill, { ...caller, body })).skill

export const updateBrainSkill = async (caller: Caller, slug: string, body: { description?: string; body?: string }) => (await hub(mobileApi.updateBrainSkill, { ...caller, params: { slug }, body })).skill

export const deleteBrainSkill = (caller: Caller, slug: string) => hub(mobileApi.deleteBrainSkill, { ...caller, params: { slug } })

export const setBrainSkillAudience = async (caller: Caller, slug: string, audience: BrainSkillAudience) => (await hub(mobileApi.setBrainSkillAudience, { ...caller, params: { slug }, body: { audience } })).skill

export const setBrainSkillJoinLock = async (caller: Caller, slug: string, locked: boolean) => (await hub(mobileApi.setBrainSkillJoinLock, { ...caller, params: { slug }, body: { locked } })).skill

export const fetchBrainSkillRevisions = async (caller: Caller, slug: string) => (await hub(mobileApi.listBrainSkillRevisions, { ...caller, params: { slug } })).revisions

export const fetchBrainSkillRevision = (caller: Caller, slug: string, revisionId: string) => hub(mobileApi.getBrainSkillRevision, { ...caller, params: { slug, revisionId } })

export const restoreBrainSkillRevision = async (caller: Caller, slug: string, revisionId: string, expectedHash?: string) => (await hub(mobileApi.revertBrainSkill, { ...caller, params: { slug }, body: { revisionId, expectedHash } })).skill

export const fetchShareableSkills = (caller: Caller) => hub(mobileApi.listShareableSkills, caller)

export const shareSkillToBrain = async (caller: Caller, agentId: string, slug: string) => (await hub(mobileApi.shareSkillToBrain, { ...caller, body: { agentId, slug } })).skill

export const fetchSharedFiles = (caller: Caller, path: string) => hub(mobileApi.listSharedFiles, { ...caller, query: { path } })

export const fetchSharedTables = async (caller: Caller) => (await hub(mobileApi.listSharedTables, caller)).tables

export const fetchSharedTable = (caller: Caller, table: string, offset: number) => hub(mobileApi.readSharedTable, { ...caller, params: { table }, query: { offset, limit: 50 } })

function exportFolder(): Directory {
    const folder = new Directory(Paths.cache, 'brain-export', String(Date.now()))
    folder.create({ intermediates: true })
    return folder
}

// The page as the Markdown file the web downloads, in the cache, for the share sheet.
export async function brainPageFile(page: Pick<BrainPage, 'slug' | 'title' | 'content'>): Promise<string> {
    const file = new File(exportFolder(), `${page.slug}.md`)
    await file.write(brainPageMarkdown(page))
    return file.uri
}

// Every page the person may read, as the hub's ZIP, in the cache. Read by fetch rather than downloaded,
// so a refusal (a machine not updated yet) keeps its code and reads in the person's language.
export async function downloadBrainPages(caller: Caller): Promise<string> {
    const res = await fetch(`${environment.apiUrl}${hubPath(mobileApi.exportBrainPages, {})}`, { headers: fileHeaders(caller) })
    if (!res.ok) throw apiErrorOf(res.status, await res.json().catch(() => null), translatorFor('mobileCommon')('errors.generic'))
    const file = new File(exportFolder(), 'brain-pages.zip')
    await file.write(new Uint8Array(await res.arrayBuffer()))
    return file.uri
}
