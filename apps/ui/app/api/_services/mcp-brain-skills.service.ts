import 'server-only'

import { visibleSpaceIds, type Actor } from '@/app/api/_auth/access'
import { assertPermission } from '@/app/api/_auth/permissions'
import { memberBrainAuthor } from '@/app/api/_auth/signature'
import { deleteBrainSkill, EngineRequestError, listBrainSkills, readBrainSkill, shareSkillToBrain, updateBrainSkill } from '@/lib/engine/client'
import { asString, asStringArray, requireConfirmation, requireString } from '@/lib/mcp/args'
import { memberBehindKey, memberEmailOf } from '@/lib/mcp/member'
import type { SkillAudience } from '@/lib/brain/skill-audience'
import { FOREMAN_AGENT_ID, brainSkillUpdateSchema, type BrainSkill, type BrainSkillUpdate } from '@rerun/contracts'
import { engineAudienceOf, hubSkillOf, readAudienceDirectory, requireSkillAudience, saveSkillAudience, type AudienceDirectory } from './brain-skill-audience.service'
import { resolveAgentTarget } from './chat.service'
import { dispatchConversationTool } from './mcp-conversations.service'
import { workspaceMachine } from './mcp-machine'


function skillError(err: unknown, slug: string): Error {
    if (err instanceof EngineRequestError && err.status === 404) return new Error(`No skill "${slug}" in the Brain, or the machine of this workspace must be updated first. list_brain_skills gives the slugs.`)
    if (err instanceof EngineRequestError && err.status === 409) return new Error(`The Brain already has a skill under "${slug}", or "${slug}" belongs to an app and cannot be shared.`)
    return err instanceof Error ? err : new Error('The Brain could not be reached.')
}

// What the member behind the key can see: the Boxes they open and the coworkers sitting in them, and
// the Chief of Staff, which sits in no Box and which every member uses.
async function visibleTo(actor: Actor, directory: AudienceDirectory) {
    const spaces = await visibleSpaceIds(actor)
    const sees = (coworker: { id: string; spaceId: string }) => spaces === 'all' || coworker.id === FOREMAN_AGENT_ID || spaces.has(coworker.spaceId)
    return {
        boxes: new Set(directory.boxes.filter(box => spaces === 'all' || spaces.has(box.id)).map(box => box.id)),
        coworkers: new Set(directory.coworkers.filter(sees).map(coworker => coworker.id)),
    }
}

function audienceView(audience: SkillAudience, directory: AudienceDirectory, visible: { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> }) {
    if (!audience) return { wholeWorkspace: true, boxes: [], coworkers: [] }
    return {
        wholeWorkspace: false,
        boxes: directory.boxes.filter(box => audience.boxes.includes(box.id) && visible.boxes.has(box.id)).map(box => ({ id: box.id, name: box.name })),
        coworkers: directory.coworkers.filter(coworker => audience.coworkers.includes(coworker.id) && visible.coworkers.has(coworker.id)).map(coworker => ({ id: coworker.id, name: coworker.name })),
    }
}

// The coworkers an admin let change what the skill says, among the ones the member can see.
function editorsView(editors: string[], directory: AudienceDirectory, visible: { coworkers: ReadonlySet<string> }) {
    return directory.coworkers.filter(coworker => editors.includes(coworker.id) && visible.coworkers.has(coworker.id)).map(coworker => ({ id: coworker.id, name: coworker.name }))
}

function skillView(skill: BrainSkill, directory: AudienceDirectory, visible: { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> }) {
    return {
        slug: skill.slug,
        name: skill.name,
        description: skill.description,
        author: skill.author,
        audience: audienceView(skill.audience, directory, visible),
        editors: editorsView(skill.editors, directory, visible),
    }
}

// Ids the member named: every one must be a Box or a coworker they can see.
function checkedIds(ids: string[], known: ReadonlySet<string>, kind: 'Box' | 'coworker'): string[] {
    const unknown = ids.filter(id => !known.has(id))
    if (unknown.length > 0) throw new Error(`Unknown ${kind} id${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}. ${kind === 'Box' ? 'list_spaces' : 'list_agents'} gives the ids.`)
    return [...new Set(ids)]
}

function readIds(value: unknown): { boxes: string[]; coworkers: string[] } {
    const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
    return { boxes: asStringArray(record.boxes), coworkers: asStringArray(record.coworkers) }
}

async function listSkills(actor: Actor) {
    await assertPermission(actor, 'brain.read')
    const conn = await workspaceMachine(actor.workspaceId)
    const [skills, directory] = await Promise.all([listBrainSkills(conn).catch(err => Promise.reject(skillError(err, ''))), readAudienceDirectory(actor.workspaceId)])
    const visible = await visibleTo(actor, directory)
    return { skills: skills.map(skill => skillView(hubSkillOf(skill, directory), directory, visible)) }
}

// What the skill says and the files it bundles (their paths: their content stays on the machine).
function contentView(skill: BrainSkill, directory: AudienceDirectory, visible: { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> }) {
    return { ...skillView(skill, directory, visible), body: skill.body, files: skill.files, addedAt: skill.addedAt, updatedAt: skill.updatedAt }
}

async function getSkill(actor: Actor, args: Record<string, unknown>) {
    await assertPermission(actor, 'brain.read')
    const slug = requireString(args.slug, 'slug')
    const conn = await workspaceMachine(actor.workspaceId)
    const [skill, directory] = await Promise.all([readBrainSkill(conn, slug).catch(err => Promise.reject(skillError(err, slug))), readAudienceDirectory(actor.workspaceId)])
    const visible = await visibleTo(actor, directory)
    return contentView(hubSkillOf(skill, directory), directory, visible)
}

// A null or empty field is one the caller did not pass, as for every other tool of this server.
function readSkillUpdate(args: Record<string, unknown>): BrainSkillUpdate {
    const body = asString(args.body)
    const description = asString(args.description)
    if (body === undefined && description === undefined) throw new Error('Pass body, description or both: the new text replaces the old one.')
    const patch = brainSkillUpdateSchema.safeParse({ body, description })
    if (!patch.success) throw new Error('body is the whole text of the skill and cannot be empty.')
    return patch.data
}

// The same change as Edit in the Brain: the machine keeps the version before it in the skill's history,
// signed by the member behind the key. Its files stay as they are.
async function updateSkill(actor: Actor, args: Record<string, unknown>) {
    await assertPermission(actor, 'brain.approve')
    const slug = requireString(args.slug, 'slug')
    const patch = readSkillUpdate(args)
    const member = memberBehindKey(actor)
    const conn = await workspaceMachine(actor.workspaceId)
    const author = await memberBrainAuthor(member, await memberEmailOf(member))
    const [updated, directory] = await Promise.all([updateBrainSkill(conn, slug, { ...patch, author }).catch(err => Promise.reject(skillError(err, slug))), readAudienceDirectory(actor.workspaceId)])
    const visible = await visibleTo(actor, directory)
    return { updated: true, skill: contentView(hubSkillOf(updated, directory), directory, visible) }
}

async function shareSkill(actor: Actor, args: Record<string, unknown>) {
    const agentId = requireString(args.agentId, 'agentId')
    const slug = requireString(args.slug, 'slug')
    await assertPermission(actor, 'brain.approve')
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
    await requireSkillAudience(conn)
    const directory = await readAudienceDirectory(actor.workspaceId)
    const visible = await visibleTo(actor, directory)
    // The Chief of Staff signs `agent:foreman`, the author "Added by" reads it as.
    const coworker = engineAgentId === FOREMAN_AGENT_ID ? undefined : directory.coworkers.find(item => item.id === agentId)
    const audience: SkillAudience =
        args.wholeWorkspace === true
            ? null
            : { boxes: checkedIds(asStringArray(args.boxes), visible.boxes, 'Box'), coworkers: [agentId, ...checkedIds(asStringArray(args.coworkers), visible.coworkers, 'coworker')] }
    const author = `agent:${coworker?.handle ?? coworker?.name ?? engineAgentId}`
    try {
        const shared = hubSkillOf(await shareSkillToBrain(conn, engineAgentId, slug, author, engineAudienceOf(audience, directory) ?? undefined), directory)
        return { shared: true, skill: skillView(shared, directory, visible) }
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) throw new Error(`Coworker "${agentId}" has no skill of its own under "${slug}". list_skills gives its slugs.`)
        throw skillError(err, slug)
    }
}

async function setAudience(actor: Actor, args: Record<string, unknown>) {
    await assertPermission(actor, 'brain.approve')
    const slug = requireString(args.slug, 'slug')
    const conn = await workspaceMachine(actor.workspaceId)
    await requireSkillAudience(conn)
    const directory = await readAudienceDirectory(actor.workspaceId)
    const visible = await visibleTo(actor, directory)
    const skill = hubSkillOf(await readBrainSkill(conn, slug).catch(err => Promise.reject(skillError(err, slug))), directory)
    const current = skill.audience
    const add = readIds(args.add)
    const remove = readIds(args.remove)

    // A skill of the whole workspace is only narrowed on purpose: `add` alone would otherwise drop every
    // coworker but the ones added.
    if (current === null && args.wholeWorkspace !== false && args.wholeWorkspace !== true) {
        if (remove.boxes.length > 0 || remove.coworkers.length > 0) {
            throw new Error(`"${slug}" is used by the whole workspace. Pass wholeWorkspace false with the Boxes and coworkers to keep in add.`)
        }
        return { skill: skillView(skill, directory, visible), unchanged: true, note: 'Already used by the whole workspace: every coworker uses it. Pass wholeWorkspace false with add to narrow it to them.' }
    }

    let next: SkillAudience
    if (args.wholeWorkspace === true) {
        next = null
    } else {
        const base = current ?? { boxes: [], coworkers: [] }
        const addBoxes = checkedIds(add.boxes, visible.boxes, 'Box')
        const addCoworkers = checkedIds(add.coworkers, visible.coworkers, 'coworker')
        const dropBoxes = new Set(checkedIds(remove.boxes, visible.boxes, 'Box'))
        const dropCoworkers = new Set(checkedIds(remove.coworkers, visible.coworkers, 'coworker'))
        next = {
            boxes: [...new Set([...base.boxes, ...addBoxes])].filter(id => !dropBoxes.has(id)),
            coworkers: [...new Set([...base.coworkers, ...addCoworkers])].filter(id => !dropCoworkers.has(id)),
        }
    }
    const saved = await saveSkillAudience({ conn, workspaceId: actor.workspaceId, slug, audience: next, visible })
    return { skill: skillView(saved, directory, visible) }
}

async function deleteSkill(actor: Actor, args: Record<string, unknown>) {
    await assertPermission(actor, 'brain.approve')
    const slug = requireString(args.slug, 'slug')
    requireConfirmation(args, 'the skill of the Brain and its files, which every coworker that uses it loses')
    const conn = await workspaceMachine(actor.workspaceId)
    await deleteBrainSkill(conn, slug).catch(err => Promise.reject(skillError(err, slug)))
    return { slug, deleted: true }
}

// Chained after the Brain's pages: the conversations come next.
export async function dispatchBrainSkillTool(actor: Actor, name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
        case 'list_brain_skills':
            return listSkills(actor)
        case 'get_brain_skill':
            return getSkill(actor, args)
        case 'update_brain_skill':
            return updateSkill(actor, args)
        case 'share_skill_to_brain':
            return shareSkill(actor, args)
        case 'set_brain_skill_audience':
            return setAudience(actor, args)
        case 'delete_brain_skill':
            return deleteSkill(actor, args)
        default:
            return await dispatchConversationTool(actor, name, args)
    }
}
