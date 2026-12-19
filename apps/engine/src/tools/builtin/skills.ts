import { existsSync, statSync } from 'node:fs'
import { cp, lstat, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { errorMessage, FOREMAN_AGENT_ID, brainSkillReadOnlyError, connectorSkillReadOnlyError } from '@rerun/contracts'
import { parseFrontmatter } from '../../skills/frontmatter.js'
import { skillPreview } from '../../skills/index.js'
import { SKILL_STYLE } from '../../skills/style.js'
import { deleteSkill, deleteSkillFile, readShelfSkill, readSkill, resolveShelfSkillFile, skillExists, skillSlugFor, writeSkill, writeSkillFile, agentSkillShelf, type SkillShelf } from '../../skills/loader.js'
import {
    brainSkillEditableBy,
    brainSkillExists,
    brainSkillShelf,
    brainSkillUsableBy,
    deleteBrainSkillFile,
    joinBrainSkill,
    skillCatalog,
    type UsableSkillSummary,
    listUsableSkillSummaries,
    readBrainSkill,
    shareAgentSkillToBrain,
    updateBrainSkill,
    writeBrainSkillFile,
} from '../../skills/brain.js'
import { agentSpaceId } from '../../brain/boxes.js'
import { listAgentIndex } from '../../db/repos/agents.js'
import { callTargetsOf, resolveTargetAgent } from './call-agent.js'
import { paginateText } from '../../files/store.js'
import { resolveWithinReal } from '../sandbox.js'
import { skillDir, workspaceDir } from '../../config/paths.js'
import { connectorSkillOwners } from '../../services/registry.js'
import type { RunContext } from '../../runtime/context.js'

const skillListInput = z.object({
    query: z.string().optional(),
    offset: z.number().int().nonnegative().optional(),
})

// Search the full descriptions, then fit the matches into the tool result. The next page starts
// at the first skill that did not fit, so even an unfiltered list can reach the whole catalog.
function skillPage(skills: UsableSkillSummary[], { query, offset = 0 }: z.infer<typeof skillListInput>, origin: (skill: UsableSkillSummary) => string): string {
    const terms = query?.trim().toLowerCase().replace(/^\//, '').split(/\s+/).filter(Boolean) ?? []
    const lines: string[] = []
    let count = 0
    let remaining = 8_000
    for (const skill of skills) {
        if (terms.length) {
            const text = `${skill.name} ${skill.slug} ${skill.description}`.toLowerCase()
            if (!terms.every(term => text.includes(term))) continue
        }
        if (count++ < offset) continue
        const description = skillPreview(skill.description, terms.length ? 500 : 240)
        const line = `- ${skillPreview(skill.name, 80)} (${skill.slug}): ${description}${origin(skill)}`
        if (line.length + 1 > remaining && lines.length) {
            lines.push(`More matches. Repeat with offset ${offset + lines.length} or narrow the query.`)
            break
        }
        lines.push(line)
        remaining -= line.length + 1
    }
    return lines.join('\n') || 'No matching skills on this page.'
}

export function skillTools(ctx: RunContext): ToolSet {
    const id = ctx.agent.id

    // Read at call time, not once per run: a connector installed mid-conversation must protect
    // its skills from the very next tool call.
    async function readOnlyReason(slug: string): Promise<string | null> {
        const service = (await connectorSkillOwners(id)).get(slug)
        return service ? connectorSkillReadOnlyError(slug, service) : null
    }

    // A coworker's own skill wins over the Brain's under the same slug, as everywhere else. A skill of
    // the Brain it is not in the audience of is not its own to read until it joins it, unless it is one
    // of its editors.
    async function shelfOf(slug: string): Promise<{ shelf: SkillShelf; fromBrain: boolean; editor: boolean } | { refusal: string }> {
        if (skillExists(id, slug)) return { shelf: agentSkillShelf(id), fromBrain: false, editor: false }
        const editor = await brainSkillEditableBy(id, slug)
        if (editor || (await brainSkillUsableBy(id, slug))) return { shelf: brainSkillShelf(), fromBrain: true, editor }
        if (brainSkillExists(slug)) return { refusal: `You do not use the Brain skill "${slug}" yet. Join it with skill_brain_join if you need it.` }
        return { refusal: `Skill not found: ${slug}` }
    }

    // A write names a skill the coworker does not hold: the Brain's is shared and read-only here.
    const notOwn = (slug: string): string => (brainSkillExists(slug) ? brainSkillReadOnlyError(slug) : `Skill not found: ${slug}`)

    // Where a write of the content lands: the coworker's own skill, or a skill of the Brain an admin
    // named it an editor of, changed in place so every coworker that uses it reads the new version.
    async function writableShelf(slug: string): Promise<'own' | 'brain' | { refusal: string }> {
        if (skillExists(id, slug)) {
            const readOnly = await readOnlyReason(slug)
            return readOnly ? { refusal: readOnly } : 'own'
        }
        if (await brainSkillEditableBy(id, slug)) return 'brain'
        return { refusal: notOwn(slug) }
    }

    // Creating a skill under the name of a Brain skill it edits would hide that skill behind a copy.
    async function editedBrainSkillUnder(name: string): Promise<string | null> {
        const slug = await skillSlugFor(agentSkillShelf(id), name)
        if (!slug || skillExists(id, slug) || !(await brainSkillEditableBy(id, slug))) return null
        return `The Brain already has the skill "${slug}", and you can edit it: change it with skill_edit (or skill_update for a full rewrite) instead of creating a copy.`
    }

    return {
        skill_list: tool({
            description: 'List or search your skills.',
            inputSchema: skillListInput,
            execute: async input => {
                const skills = await listUsableSkillSummaries(id)
                if (skills.length === 0) return 'No skills yet.'
                const owners = await connectorSkillOwners(id)
                return skillPage(skills, input, skill => {
                    if (skill.fromBrain) return skill.editor ? ' [shared from the Brain, you can edit it]' : ' [read-only, shared from the Brain]'
                    const service = owners.get(skill.slug)
                    return service ? ` [read-only, installed by the ${service} app]` : ''
                })
            },
        }),
        skill_brain_list: tool({
            description: 'List or search the skills of the company Brain you do not use yet.',
            inputSchema: skillListInput,
            execute: async input => {
                const { joinable } = await skillCatalog(id)
                if (joinable.length === 0) return 'You already use every skill of the Brain.'
                return skillPage(joinable, input, skill => skill.editor ? ' [you can edit it]' : '')
            },
        }),
        skill_brain_join: tool({
            description: 'Start using a skill of the Brain listed by skill_brain_list, then read it with skill_read.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!brainSkillExists(slug)) return `No skill "${slug}" in the Brain. List them with skill_brain_list.`
                if (skillExists(id, slug)) return `You already have a skill of your own under "${slug}": it wins over the Brain's.`
                const skill = await joinBrainSkill(slug, id)
                return `You now use the Brain skill ${skill.name} (${slug}). Read it with skill_read.`
            },
        }),
        skill_share: tool({
            description: 'Move one of your own skills into the company Brain, so other coworkers use the same copy. You keep using it, read-only.',
            inputSchema: z.object({
                slug: z.string(),
                coworkers: z.array(z.string()).optional().describe('Names or ids of other coworkers who use it'),
                myBox: z.boolean().optional().describe('Every coworker of your Box uses it'),
                wholeWorkspace: z.boolean().optional(),
            }),
            execute: async ({ slug, coworkers = [], myBox = false, wholeWorkspace = false }) => {
                if (!skillExists(id, slug)) return brainSkillExists(slug) ? `"${slug}" is already in the Brain. Use skill_brain_join to use it.` : `Skill not found: ${slug}`
                const readOnly = await readOnlyReason(slug)
                if (readOnly) return readOnly
                if (brainSkillExists(slug)) return `A skill under "${slug}" is already in the Brain. Rename yours with skill_update first.`
                const targets = coworkers.length > 0 ? callTargetsOf(await listAgentIndex(), id, ctx.callableAgentIds).filter(agent => agent.id !== FOREMAN_AGENT_ID) : []
                const named: string[] = []
                for (const ref of coworkers) {
                    const resolved = resolveTargetAgent(ref, targets)
                    if ('error' in resolved) return `Could not share with "${ref}": ${resolved.error}`
                    named.push(resolved.agent.id)
                }
                const box = myBox ? await agentSpaceId(id) : null
                if (myBox && !box) return 'You are not in a Box: name the coworkers instead, or share it with the whole workspace.'
                const audience = wholeWorkspace ? undefined : { boxes: box ? [box] : [], coworkers: named }
                const skill = await shareAgentSkillToBrain(id, slug, `agent:${ctx.agent.config?.name ?? id}`, audience)
                const who = wholeWorkspace ? 'the whole workspace' : [box && 'your Box', named.length > 0 && `${named.length} other coworker${named.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ') || 'you only'
                return `${skill.name} is in the Brain, used by ${who}. You keep using it, read-only from now on: a person changes it in the Brain.`
            },
        }),
        skill_read: tool({
            description: 'Read the full procedure of a skill before using it.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                const found = await shelfOf(slug)
                if ('refusal' in found) return found.refusal
                const skill = await readShelfSkill(found.shelf, slug)
                const service = found.fromBrain ? undefined : (await connectorSkillOwners(id)).get(slug)
                const origin = found.fromBrain
                    ? found.editor
                        ? `_This skill is shared from the Brain. You can edit its content (skill_edit, skill_update, skill_write_file, skill_delete_file): every coworker that uses it reads your change. Only a person removes it or changes who uses it._\n\n`
                        : `_This skill is shared from the Brain and is read-only._\n\n`
                    : service
                      ? `_This skill was installed by the ${service} app and is read-only._\n\n`
                      : ''
                const files = skill.files.length
                    ? `\n\nThis skill bundles these files. Read one with skill_read_file only when the procedure above points to it — never load them all upfront.\n${skill.files.map(f => `- ${f}`).join('\n')}`
                    : ''
                return `# ${skill.name}\n\n${origin}${skill.body}${files}`
            },
        }),
        skill_read_file: tool({
            description:
                'Read one 100,000-character page of a file bundled with a skill, such as a reference document under references/. Call this only when the skill procedure tells you to, and only for the file it names. When more remains, call again with the returned next offset.',
            inputSchema: z.object({
                slug: z.string(),
                path: z.string().describe('Path of the file relative to the skill folder, e.g. references/checklist.md'),
                offset: z.number().int().nonnegative().default(0).describe('Character offset to start at. Use the offset named in the previous page to continue.'),
            }),
            execute: async ({ slug, path, offset = 0 }) => {
                const found = await shelfOf(slug)
                if ('refusal' in found) return found.refusal
                if (!Number.isInteger(offset) || offset < 0) return 'offset must be a non-negative integer.'
                try {
                    const content = await readFile(await resolveShelfSkillFile(found.shelf, slug, path), 'utf8')
                    const page = paginateText(content, offset)
                    if (offset === 0 && !page.truncated) return page.content

                    const range = page.content.length > 0 ? `characters ${offset}-${offset + page.content.length - 1}` : `0 characters at offset ${offset}`
                    const continuation = page.nextOffset === null ? 'End of file.' : `Call skill_read_file again with offset ${page.nextOffset} to continue.`
                    return `[Reading ${path}: ${range} of ${page.totalChars}. ${continuation}]\n\n${page.content}`
                } catch (err) {
                    return `Could not read ${path} in ${slug}: ${errorMessage(err)}`
                }
            },
        }),
        skill_write_file: tool({
            description:
                'Create or overwrite a file bundled with a skill. Use it to keep SKILL.md short: move long checklists, banks, examples or corpora into references/ and point at them from the procedure, so they are only loaded when needed.',
            inputSchema: z.object({
                slug: z.string(),
                path: z.string().describe('Path of the file relative to the skill folder, e.g. references/checklist.md'),
                content: z.string(),
            }),
            execute: async ({ slug, path, content }) => {
                const target = await writableShelf(slug)
                if (typeof target === 'object') return target.refusal
                try {
                    if (target === 'brain') await writeBrainSkillFile(slug, path, content)
                    else await writeSkillFile(id, slug, path, content)
                    return `Wrote ${path} in skill ${slug}`
                } catch (err) {
                    return `Could not write ${path} in ${slug}: ${errorMessage(err)}`
                }
            },
        }),
        skill_delete_file: tool({
            description: 'Delete a file bundled with a skill.',
            inputSchema: z.object({ slug: z.string(), path: z.string() }),
            execute: async ({ slug, path }) => {
                const target = await writableShelf(slug)
                if (typeof target === 'object') return target.refusal
                try {
                    if (target === 'brain') await deleteBrainSkillFile(slug, path)
                    else await deleteSkillFile(id, slug, path)
                    return `Deleted ${path} from skill ${slug}`
                } catch (err) {
                    return `Could not delete ${path} in ${slug}: ${errorMessage(err)}`
                }
            },
        }),
        skill_create: tool({
            description:
                `Create a new reusable skill as a SKILL.md file, only when the user asks for a skill outright or tells you to go ahead: never on your own initiative, which is what skill_propose is for. Write it in this style: ${SKILL_STYLE} Move a long checklist, example bank or corpus into a references/ file with skill_write_file, point at it from the procedure, and read it back with skill_read_file only at the step that needs it.`,
            inputSchema: z.object({
                name: z.string(),
                description: z.string().describe('One line describing when to use this skill'),
                body: z.string().describe('The full markdown procedure'),
            }),
            execute: async ({ name, description, body }) => {
                const edited = await editedBrainSkillUnder(name)
                if (edited) return edited
                // writeSkill overwrites whatever sits at that slug, so a colliding name would
                // silently replace a connector's SKILL.md.
                const readOnly = await readOnlyReason(await skillSlugFor(agentSkillShelf(id), name))
                if (readOnly) return readOnly
                const skill = await writeSkill(id, name, description, body)
                return `Created skill ${skill.slug}`
            },
        }),
        skill_import: tool({
            description:
                'Create a skill from a markdown file already in your workspace, or from a whole skill folder containing a SKILL.md plus its references. Prefer this over reading the files then calling skill_create. Frontmatter name and description are used when present.',
            inputSchema: z.object({
                sourcePath: z.string().describe('Path to the source markdown file, or to a folder containing SKILL.md, relative to your workspace'),
                name: z.string().optional().describe('Override the skill name; defaults to the frontmatter name or the file name'),
                description: z.string().optional().describe('Override the one-line description; defaults to the frontmatter description'),
            }),
            execute: async ({ sourcePath, name, description }) => {
                const root = workspaceDir(id)
                const source = await resolveWithinReal(root, sourcePath)
                if (!existsSync(source)) return `Source not found: ${sourcePath}`
                const isDir = statSync(source).isDirectory()
                const markdownPath = isDir ? join(source, 'SKILL.md') : source
                if (isDir && !existsSync(markdownPath)) return `No SKILL.md in ${sourcePath}`
                const { data, body } = parseFrontmatter(await readFile(markdownPath, 'utf8'))
                const fallbackName = isDir ? basename(sourcePath) : basename(sourcePath).replace(/\.md$/, '')
                const finalName = name ?? (typeof data.name === 'string' ? data.name : fallbackName)
                const finalDescription = description ?? (typeof data.description === 'string' ? data.description : '')
                const edited = await editedBrainSkillUnder(finalName)
                if (edited) return edited
                const readOnly = await readOnlyReason(await skillSlugFor(agentSkillShelf(id), finalName))
                if (readOnly) return readOnly
                const skill = await writeSkill(id, finalName, finalDescription, body)
                if (!isDir) return `Imported skill ${skill.slug}`
                // A link in the pack is left behind rather than copied: once inside the skill folder it
                // would point wherever it likes, and the skill readers only check the path they are given.
                await cp(source, skillDir(id, skill.slug), {
                    recursive: true,
                    force: true,
                    dereference: false,
                    filter: async entry => entry !== markdownPath && !(await lstat(entry)).isSymbolicLink(),
                })
                const imported = await readSkill(id, skill.slug)
                return `Imported skill ${skill.slug} with ${imported.files.length} bundled file${imported.files.length === 1 ? '' : 's'}`
            },
        }),
        skill_edit: tool({
            description:
                'Make a surgical edit to a skill body by replacing an exact string — this is the default way to change a skill and it preserves everything else. Prefer this over skill_update for any partial change. By default oldString must match exactly once.',
            inputSchema: z.object({
                slug: z.string(),
                oldString: z.string().describe('The exact text to replace'),
                newString: z.string().describe('The text to insert in its place'),
                replaceAll: z.boolean().default(false).describe('Replace every occurrence instead of requiring a unique match'),
            }),
            execute: async ({ slug, oldString, newString, replaceAll }) => {
                const target = await writableShelf(slug)
                if (typeof target === 'object') return target.refusal
                if (oldString === newString) return 'oldString and newString are identical; nothing to do.'
                const current = target === 'brain' ? await readBrainSkill(slug) : await readSkill(id, slug)
                const occurrences = current.body.split(oldString).length - 1
                if (occurrences === 0) return `oldString not found in ${slug}`
                if (occurrences > 1 && !replaceAll) return `oldString matches ${occurrences} times in ${slug}; pass replaceAll or provide a more specific string.`
                const body = replaceAll ? current.body.split(oldString).join(newString) : current.body.replace(oldString, newString)
                if (target === 'brain') await updateBrainSkill(slug, { body })
                else await writeSkill(id, current.name, current.description, body)
                return `Edited skill ${slug} (${occurrences} replacement${occurrences === 1 ? '' : 's'})`
            },
        }),
        skill_update: tool({
            description:
                'Overwrites the entire skill, discarding all of its existing content. Use ONLY for a deliberate full rewrite. For ANY partial change — adding, refining or fixing part of a skill — use skill_edit instead, never this.',
            inputSchema: z.object({ slug: z.string(), description: z.string(), body: z.string() }),
            execute: async ({ slug, description, body }) => {
                const target = await writableShelf(slug)
                if (typeof target === 'object') return target.refusal
                if (target === 'brain') {
                    await updateBrainSkill(slug, { description, body })
                    return `Updated skill ${slug} in the Brain`
                }
                const current = await readSkill(id, slug)
                await writeSkill(id, current.name, description, body)
                return `Updated skill ${slug}`
            },
        }),
        skill_delete: tool({
            description: 'Delete a skill you no longer need.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!skillExists(id, slug)) {
                    if (await brainSkillEditableBy(id, slug)) return `"${slug}" is shared from the Brain: you can edit its content, but only a person removes it or changes who uses it.`
                    return notOwn(slug)
                }
                const readOnly = await readOnlyReason(slug)
                if (readOnly) return readOnly
                await deleteSkill(id, slug)
                return `Deleted skill ${slug}`
            },
        }),
    }
}
