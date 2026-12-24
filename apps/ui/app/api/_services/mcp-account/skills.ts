import { connectorSkillReadOnlyError, engineSlug } from '@rerun/contracts'
import { z } from 'zod'

import { deleteSkill as engineDeleteSkill, EngineRequestError, getSkill as engineGetSkill, importSkill as engineImportSkill, listSkills as engineListSkills, readBrainSkill } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { mcpArg, parseArgs, requireConfirmation } from '@/lib/mcp/args'
import { connectorSkillOwners, readRegistry } from '@/lib/services/registry'
import { describeSkillFiles, normalizeSkillFilePath, planSkillFileRemovals, readSkillReferenceFile, removeSkillFiles } from '@/lib/skills/reference-files'

import { resolveAgentTarget } from '../chat.service'
import { agentIdArgs, agentSlugArgs, type AccountToolHandler } from './context'

type SkillFile = { path: string; content: string }

// A malformed entry is rejected rather than dropped: silently skipping it would answer "skill
// written" on a call whose reference file never landed.
function asSkillFiles(v: unknown): SkillFile[] {
    if (v === undefined) return []
    if (!Array.isArray(v)) throw new Error('files must be an array, e.g. [{"path": "references/api.md", "content": "…"}].')
    return v.map((entry, index) => {
        const { path, content } = (entry ?? {}) as { path?: unknown; content?: unknown }
        if (typeof path !== 'string' || !path || typeof content !== 'string') {
            throw new Error(`files[${index}] needs a non-empty "path" and a "content" string.`)
        }
        return { path, content }
    })
}

function readOffset(value: unknown): number {
    if (value === undefined) return 0
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error('offset must be a non-negative integer.')
    return value
}

// The import endpoint reads a SKILL.md, but takes name and description as explicit fields
// that win over the frontmatter — so they never have to survive a round trip through YAML we
// wrote by hand. The empty block is there so a body opening on a `---` rule isn't swallowed
// as frontmatter.
function toSkillMarkdown(body: string): string {
    return `---\n---\n\n${body.trim()}\n`
}

// A slug the coworker does not hold is often a skill of the Brain, which get_skill cannot read: the
// engine's bare 404 would otherwise leave the caller with no way forward.
async function missingSkillError(conn: EngineConnection, agentId: string, slug: string): Promise<Error> {
    const inBrain = await readBrainSkill(conn, slug).then(
        () => true,
        () => false
    )
    if (inBrain) return new Error(`"${slug}" is a skill of the Brain, not one of this coworker's own: read it with get_brain_skill.`)
    return new Error(`Coworker "${agentId}" has no skill "${slug}". list_skills gives its slugs.`)
}

const skillFileArgs = z.object({ agentId: mcpArg.required('agentId'), slug: mcpArg.required('slug'), offset: mcpArg.read(readOffset), path: mcpArg.required('path') })

const upsertSkillArgs = z.object({
    agentId: mcpArg.required('agentId'),
    files: mcpArg.read(asSkillFiles),
    name: mcpArg.required('name'),
    body: mcpArg.required('body'),
    slug: mcpArg.string(),
    description: mcpArg.string(),
    removeFiles: mcpArg.stringArray(),
})

export const skillTools: Record<string, AccountToolHandler> = {
    list_skills: async ({ actor, args }) => {
        const { agentId } = parseArgs(agentIdArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const skills = await engineListSkills(conn, engineAgentId)
        const owners = connectorSkillOwners(await readRegistry(conn, engineAgentId))
        return {
            skills: skills.map(skill => {
                const connector = owners.get(skill.slug)
                return {
                    slug: skill.slug,
                    name: skill.name,
                    description: skill.description,
                    files: skill.files,
                    ...(connector ? { connector, readOnly: true } : {}),
                }
            }),
        }
    },

    get_skill: async ({ actor, args }) => {
        const { agentId, slug } = parseArgs(agentSlugArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const skill = await engineGetSkill(conn, engineAgentId, slug).catch(async err => {
            throw err instanceof EngineRequestError && err.status === 404 ? await missingSkillError(conn, agentId, slug) : err
        })
        const files = await describeSkillFiles(conn, engineAgentId, skill.slug, skill.files)
        const connector = connectorSkillOwners(await readRegistry(conn, engineAgentId)).get(skill.slug)
        const origin = connector ? { connector, readOnly: true } : {}
        return { ...skill, files, ...origin }
    },

    read_skill_file: async ({ actor, args }) => {
        const { agentId, slug, offset, path } = parseArgs(skillFileArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        return { slug, ...(await readSkillReferenceFile(conn, engineAgentId, slug, path, offset)) }
    },

    upsert_skill: async ({ actor, args }) => {
        const { agentId, files, name, body, slug, description, removeFiles: removals } = parseArgs(upsertSkillArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        // Both checks run before the write: a removal refused afterwards would fail the call
        // on a skill whose body had already been replaced.
        const removeFiles = planSkillFileRemovals(removals)
        const written = new Set(files.map(file => normalizeSkillFilePath(file.path)))
        const contradiction = removeFiles.find(path => written.has(path))
        if (contradiction) throw new Error(`"${contradiction}" is in both files and removeFiles. Pick one.`)

        // The engine writes with overwrite: true, so a name that slugifies onto a connector
        // skill would replace it just as surely as passing its slug.
        const target = slug ?? engineSlug(name)
        const owner = connectorSkillOwners(await readRegistry(conn, engineAgentId)).get(target)
        if (owner) throw new Error(connectorSkillReadOnlyError(target, owner))

        // One atomic call: the engine stages the whole folder and swaps it in, so a bad
        // reference file can no longer leave the body rewritten and the files missing.
        const skill = await engineImportSkill(conn, engineAgentId, toSkillMarkdown(body), files, {
            name,
            description: description ?? '',
            slug,
            overwrite: true,
        })

        // Deletions come after the swap: a failure here leaves a file behind, where deleting
        // first would lose it whenever the write that follows is rejected.
        if (removeFiles.length === 0) return { slug: skill.slug, name: skill.name, description: skill.description, files: skill.files }
        await removeSkillFiles(conn, engineAgentId, skill.slug, removeFiles)
        const updated = await engineGetSkill(conn, engineAgentId, skill.slug)
        return { slug: updated.slug, name: updated.name, description: updated.description, files: updated.files, removed: removeFiles }
    },

    delete_skill: async ({ actor, args }) => {
        requireConfirmation(args, 'the skill and its reference files')
        const { agentId, slug } = parseArgs(agentSlugArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        const owner = connectorSkillOwners(await readRegistry(conn, engineAgentId)).get(slug)
        if (owner) throw new Error(connectorSkillReadOnlyError(slug, owner))
        await engineDeleteSkill(conn, engineAgentId, slug)
        return { slug, deleted: true }
    },
}
