'use server'

import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import {
    createSkill as engineCreateSkill,
    importSkill as engineImportSkill,
    skillFilesBase,
    fetchSkillArchive as engineFetchSkillArchive,
    readFileText as engineReadFileText,
    writeFileText as engineWriteFileText,
    deleteFile as engineDeleteFile,
    deleteSkill as engineDeleteSkill,
    getSkill as engineGetSkill,
    listSkills as engineListSkills,
    listSkillSummaries as engineListSkillSummaries,
    updateSkill as engineUpdateSkill,
} from '@/lib/engine/client'
import type { EngineConnection, EngineSkill, EngineSkillFilePayload, EngineSkillSummary, EngineSkillWithSource } from '@/lib/engine/types'
import { connectorSkillOwners, connectorSkillSlugs, readRegistry } from '@/lib/services/registry'
import { TEXT_FILE_PAGE_CHARS } from '@rerun/contracts'
import { refusal, refusalOf, type ActionRefusal, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

// --- Skills tab ---

// A connector's skill is the connector's: the panels open it read-only, and every write path has
// to say the same thing, since the client flag is only a flag.
async function connectorSkillError(conn: EngineConnection, engineAgentId: string, slug: string): Promise<ActionRefusal | null> {
    const owner = connectorSkillOwners(await readRegistry(conn, engineAgentId)).get(slug)
    return owner ? refusal('connectorSkillReadOnly', { slug, service: owner }) : null
}

export async function listSkillsAction(agentId: string): Promise<EngineSkillWithSource[] | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [skills, registry] = await Promise.all([engineListSkills(conn, engineAgentId), readRegistry(conn, engineAgentId)])
        const fromConnector = connectorSkillSlugs(registry)
        return skills.map(s => ({ ...s, fromConnector: fromConnector.has(s.slug) }))
    } catch {
        return null
    }
}

// The shelf alone, for the `/` menu of the composer: no body, no file list, no registry read.
// `null` when the engine could not answer, so the `/` menu does not claim the agent has no skill.
export async function listSkillSummariesAction(agentId: string): Promise<EngineSkillSummary[] | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineListSkillSummaries(conn, engineAgentId)
    } catch {
        return null
    }
}

export async function getSkillAction(agentId: string, slug: string): Promise<EngineSkill | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineGetSkill(conn, engineAgentId, slug)
    } catch {
        return null
    }
}

export async function createSkillAction(agentId: string, params: { name: string; description: string; body: string }): Promise<SuccessResult & { skill?: EngineSkill }> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const skill = await engineCreateSkill(conn, engineAgentId, params)
        return { success: true, skill }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createSkillFailed') }
    }
}

export async function importSkillAction(agentId: string, content: string, files: EngineSkillFilePayload[] = []): Promise<SuccessResult & { skill?: EngineSkill }> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const skill = await engineImportSkill(conn, engineAgentId, content, files)
        return { success: true, skill }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'importSkillFailed') }
    }
}

export async function readSkillFileAction(agentId: string, slug: string, path: string): Promise<{ content: string; truncated: boolean } | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const page = await engineReadFileText(conn, skillFilesBase(engineAgentId, slug), path)
        return { content: page.content, truncated: page.truncated ?? page.content.length >= TEXT_FILE_PAGE_CHARS }
    } catch {
        return null
    }
}

export async function writeSkillFileAction(agentId: string, slug: string, path: string, content: string): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const readOnly = await connectorSkillError(conn, engineAgentId, slug)
        if (readOnly) return { success: false, ...readOnly }
        await engineWriteFileText(conn, skillFilesBase(engineAgentId, slug), path, content)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'saveFileFailed') }
    }
}

export async function deleteSkillFileAction(agentId: string, slug: string, path: string): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const readOnly = await connectorSkillError(conn, engineAgentId, slug)
        if (readOnly) return { success: false, ...readOnly }
        await engineDeleteFile(conn, skillFilesBase(engineAgentId, slug), path)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteFileFailed') }
    }
}

export async function downloadSkillArchiveAction(agentId: string, slug: string): Promise<SuccessResult & { base64?: string }> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const buffer = await engineFetchSkillArchive(conn, engineAgentId, slug)
        return { success: true, base64: Buffer.from(buffer).toString('base64') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'downloadSkillFailed') }
    }
}

export async function updateSkillAction(agentId: string, slug: string, patch: { description?: string; body?: string }): Promise<SuccessResult & { skill?: EngineSkill }> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const readOnly = await connectorSkillError(conn, engineAgentId, slug)
        if (readOnly) return { success: false, ...readOnly }
        const skill = await engineUpdateSkill(conn, engineAgentId, slug, patch)
        return { success: true, skill }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateSkillFailed') }
    }
}

export async function deleteSkillAction(agentId: string, slug: string): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const readOnly = await connectorSkillError(conn, engineAgentId, slug)
        if (readOnly) return { success: false, ...readOnly }
        await engineDeleteSkill(conn, engineAgentId, slug)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteSkillFailed') }
    }
}
