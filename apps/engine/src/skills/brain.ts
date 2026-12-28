import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { FOREMAN_AGENT_ID, brainSkillAudienceSchema, brainSkillJoinLockedError, brainSkillReadOnlyError, type BrainSkill, type BrainSkillAudience, type BrainSkillRevision, type BrainSkillRevisionContent } from '@rerun/contracts'
import { agentSpaceId } from '../brain/boxes.js'
import { brainSkillsDir } from '../config/paths.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { badRequest, conflict, notFound } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { connectorSkillOwners } from '../services/registry.js'
import {
    brainSkillsMetaPath,
    currentSkillHash,
    forgetSkillVersions,
    listSkillVersions,
    readSkillVersion,
    recordMetaWritten,
    recordSkillVersion,
    restoreSkillVersion,
    undoOutsideChanges,
    type OutsideChanges,
} from './brain-history.js'
import {
    agentSkillShelf,
    deleteShelfSkill,
    deleteShelfSkillFile,
    listShelfSkills,
    listShelfSkillSummaries,
    listSkillSummaries,
    readShelfSkill,
    shelfSkillDir,
    shelfSkillExists,
    skillSlugFor,
    writeShelfSkillFile,
    writeShelfSkillFolder,
    type Skill,
    type SkillShelf,
    type SkillSummary,
} from './loader.js'

export const brainSkillShelf = (): SkillShelf => ({ root: brainSkillsDir(), staging: resolve(brainSkillsDir(), '.staging') })

// Who put each skill in the Brain, when, who uses it, which coworkers may change what it says and
// whether coworkers may join it on their own, by slug. A dotfile, so the listing (folders holding a
// SKILL.md) never shows it. An entry without an audience (every one written before it existed) is used
// by the whole workspace, one without editors is written by people only, and one without the lock is
// open to joining, so a data-dir restored from then reads as it did.
const metaSchema = z.record(
    z.string(),
    z.object({
        author: z.string().nullable(),
        addedAt: z.string(),
        audience: brainSkillAudienceSchema.optional(),
        editors: z.array(z.string()).optional(),
        joinLocked: z.boolean().optional(),
    })
)
type BrainSkillsMeta = z.infer<typeof metaSchema>

const LOCK = 'brain-skills'

async function readMeta(): Promise<BrainSkillsMeta> {
    if (!existsSync(brainSkillsMetaPath())) return {}
    try {
        return metaSchema.parse(JSON.parse(await readFile(brainSkillsMetaPath(), 'utf8')))
    } catch {
        return {}
    }
}

async function writeMeta(meta: BrainSkillsMeta): Promise<void> {
    await mkdir(brainSkillsDir(), { recursive: true })
    const content = `${JSON.stringify(meta, null, 4)}\n`
    await writeFileAtomic(brainSkillsMetaPath(), content)
    await recordMetaWritten(content)
}

// A change through the Brain first puts back what was changed outside it, so a write never takes a
// tampered file in as the skill's new version.
function changeSkills<T>(fn: () => Promise<T>): Promise<T> {
    return withKeyedLock(LOCK, async () => {
        await undoOutsideChanges(null)
        return fn()
    })
}

// Every read of the skills of the Brain goes through here first. `author` names the coworker whose
// command just ran, when the change is known to be its own.
export function guardBrainSkills(author: string | null = null): Promise<OutsideChanges> {
    return withKeyedLock(LOCK, () => undoOutsideChanges(author))
}

async function withMeta(skill: Skill, meta: BrainSkillsMeta): Promise<BrainSkill> {
    const changed = await stat(resolve(shelfSkillDir(brainSkillShelf(), skill.slug), 'SKILL.md'))
    const entry = meta[skill.slug]
    return {
        ...skill,
        author: entry?.author ?? null,
        addedAt: entry?.addedAt ?? changed.birthtime.toISOString(),
        updatedAt: changed.mtime.toISOString(),
        audience: entry?.audience ?? null,
        editors: entry?.editors ?? [],
        joinLocked: entry?.joinLocked ?? false,
    }
}

function usesBrainSkill(audience: BrainSkillAudience | undefined, agentId: string, spaceId: string | null): boolean {
    if (!audience) return true
    return audience.coworkers.includes(agentId) || (spaceId !== null && audience.boxes.includes(spaceId))
}

const dedupe = (ids: string[]) => [...new Set(ids)]

function normaliseAudience(audience: BrainSkillAudience): BrainSkillAudience {
    return audience && { boxes: dedupe(audience.boxes), coworkers: dedupe(audience.coworkers) }
}

export const brainSkillExists = (slug: string): boolean => shelfSkillExists(brainSkillShelf(), slug)

export async function listBrainSkills(): Promise<BrainSkill[]> {
    await guardBrainSkills()
    const meta = await readMeta()
    return Promise.all((await listShelfSkills(brainSkillShelf())).map(skill => withMeta(skill, meta)))
}

async function listBrainSkillSummaries(): Promise<SkillSummary[]> {
    await guardBrainSkills()
    return listShelfSkillSummaries(brainSkillShelf())
}

async function readGuardedBrainSkill(slug: string): Promise<BrainSkill> {
    if (!brainSkillExists(slug)) throw notFound('skill')
    return withMeta(await readShelfSkill(brainSkillShelf(), slug), await readMeta())
}

export async function readBrainSkill(slug: string): Promise<BrainSkill> {
    await guardBrainSkills()
    return readGuardedBrainSkill(slug)
}

export function createBrainSkill(input: { name: string; description: string; body: string; author: string }): Promise<BrainSkill> {
    return changeSkills(async () => {
        const slug = (await skillSlugFor(brainSkillShelf(), input.name)) || `skill-${newId().slice(0, 8)}`
        const taken = brainSkillExists(slug) || (await listShelfSkillSummaries(brainSkillShelf())).some(skill => skill.name === input.name)
        if (taken) throw conflict(`A skill named "${input.name}" is already in the Brain`)
        await writeShelfSkillFolder(brainSkillShelf(), { slug, name: input.name, description: input.description, body: input.body, files: [] })
        await recordSkillVersion(slug, input.author)
        const meta = await readMeta()
        await writeMeta({ ...meta, [slug]: { author: input.author, addedAt: new Date().toISOString(), audience: null } })
        return readGuardedBrainSkill(slug)
    })
}

function updateMetaEntry(slug: string, patch: (entry: BrainSkillsMeta[string]) => BrainSkillsMeta[string]): Promise<BrainSkill> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        const meta = await readMeta()
        const entry = meta[slug] ?? { author: null, addedAt: new Date().toISOString() }
        await writeMeta({ ...meta, [slug]: patch(entry) })
        return readGuardedBrainSkill(slug)
    })
}

export function setBrainSkillAudience(slug: string, audience: BrainSkillAudience): Promise<BrainSkill> {
    return updateMetaEntry(slug, entry => ({ ...entry, audience: normaliseAudience(audience) }))
}

// Only the content: an editor never changes who uses the skill, nor removes it.
export function setBrainSkillEditors(slug: string, editors: string[]): Promise<BrainSkill> {
    return updateMetaEntry(slug, entry => ({ ...entry, editors: dedupe(editors) }))
}

export function setBrainSkillJoinLocked(slug: string, locked: boolean): Promise<BrainSkill> {
    return updateMetaEntry(slug, entry => ({ ...entry, joinLocked: locked }))
}

export async function brainSkillEditableBy(agentId: string, slug: string): Promise<boolean> {
    if (!brainSkillExists(slug)) return false
    await guardBrainSkills()
    return (await readMeta())[slug]?.editors?.includes(agentId) ?? false
}

// What an agent reads when it tries to change a skill of the Brain it may not edit. The Chief of Staff is
// never among its editors: it changes one through the hub, once the user approved (RER-1765).
export function brainSkillReadOnlyFor(agentId: string, slug: string): string {
    if (agentId !== FOREMAN_AGENT_ID) return brainSkillReadOnlyError(slug)
    return `Skill "${slug}" is shared from the Brain, and your skill_ tools only change your own skills. Change what it says with update_brain_skill, or delete it with delete_brain_skill, once the user approved it through request_approval. update_brain_skill changes its text only: its files stay as they are.`
}

// A coworker that needs a skill of the Brain takes it itself: it is named in the audience, which a
// person sees in the Brain and can take back. Unless an admin locked it: then only a person adds it.
export function joinBrainSkill(slug: string, agentId: string): Promise<BrainSkill> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        const meta = await readMeta()
        const entry = meta[slug] ?? { author: null, addedAt: new Date().toISOString() }
        const audience = entry.audience
        if (audience && !usesBrainSkill(audience, agentId, await agentSpaceId(agentId))) {
            if (entry.joinLocked) throw conflict(brainSkillJoinLockedError(slug))
            await writeMeta({ ...meta, [slug]: { ...entry, audience: { boxes: audience.boxes, coworkers: [...audience.coworkers, agentId] } } })
        }
        return readGuardedBrainSkill(slug)
    })
}

export function updateBrainSkill(slug: string, patch: { description?: string; body?: string }, author: string | null): Promise<BrainSkill> {
    return changeSkills(async () => {
        const current = await readGuardedBrainSkill(slug)
        await writeShelfSkillFolder(brainSkillShelf(), { slug, name: current.name, description: patch.description ?? current.description, body: patch.body ?? current.body, files: [] })
        await recordSkillVersion(slug, author)
        return readGuardedBrainSkill(slug)
    })
}

export function writeBrainSkillFile(slug: string, path: string, content: string, author: string): Promise<void> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await writeShelfSkillFile(brainSkillShelf(), slug, path, content)
        await recordSkillVersion(slug, author)
    })
}

export function deleteBrainSkillFile(slug: string, path: string, author: string): Promise<void> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await deleteShelfSkillFile(brainSkillShelf(), slug, path)
        await recordSkillVersion(slug, author)
    })
}

export function deleteBrainSkill(slug: string): Promise<void> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await deleteShelfSkill(brainSkillShelf(), slug)
        await forgetSkillVersions(slug)
        const { [slug]: _removed, ...meta } = await readMeta()
        await writeMeta(meta)
    })
}

export async function listBrainSkillVersions(slug: string): Promise<BrainSkillRevision[]> {
    await guardBrainSkills()
    if (!brainSkillExists(slug)) throw notFound('skill')
    return listSkillVersions(slug)
}

export async function readBrainSkillVersion(slug: string, id: string): Promise<BrainSkillRevisionContent> {
    const found = await readSkillVersion(slug, id)
    if (!found) throw notFound('revision')
    return found
}

// With expectedHash, the restore only lands on the version of the skill the person was looking at.
export function restoreBrainSkillVersion(slug: string, id: string, author: string, expectedHash?: string): Promise<BrainSkill> {
    return changeSkills(async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        if (expectedHash !== undefined && (await currentSkillHash(slug)) !== expectedHash) throw conflict(`The skill "${slug}" changed since it was read. Reload it and restore again.`)
        const restored = await restoreSkillVersion(slug, id, author)
        if (restored === 'not-found') throw notFound('revision')
        if (restored === 'no-skill-file') throw badRequest('This version holds no SKILL.md')
        return readGuardedBrainSkill(slug)
    })
}

// The coworker's own skill moves into the Brain with its files: it leaves the coworker's folder, so
// the coworker reads the Brain's copy like every other one. A skill an app installed stays the app's.
// With no audience the skill goes to the whole workspace; a list always keeps the coworker it came
// from, which would otherwise lose a skill it just had.
export function shareAgentSkillToBrain(agentId: string, slug: string, author: string, audience?: BrainSkillAudience): Promise<BrainSkill> {
    return changeSkills(async () => {
        const own = agentSkillShelf(agentId)
        if (!shelfSkillExists(own, slug)) throw notFound('skill')
        const service = (await connectorSkillOwners(agentId)).get(slug)
        if (service) throw conflict(`Skill "${slug}" belongs to the ${service} app and cannot be shared`)
        if (brainSkillExists(slug)) throw conflict(`A skill under "${slug}" is already in the Brain`)

        const shelf = brainSkillShelf()
        const staged = resolve(shelf.staging, newId())
        try {
            await cp(shelfSkillDir(own, slug), staged, { recursive: true })
            await mkdir(shelf.root, { recursive: true })
            await rename(staged, shelfSkillDir(shelf, slug))
        } finally {
            await rm(staged, { recursive: true, force: true })
        }
        await recordSkillVersion(slug, author)
        const meta = await readMeta()
        const kept = audience ? normaliseAudience({ boxes: audience.boxes, coworkers: [agentId, ...audience.coworkers] }) : null
        await writeMeta({ ...meta, [slug]: { author, addedAt: new Date().toISOString(), audience: kept } })
        await deleteShelfSkill(own, slug)
        return readGuardedBrainSkill(slug)
    })
}

// `editor`: a skill of the Brain this coworker may change the content of.
export type UsableSkillSummary = SkillSummary & { fromBrain: boolean; editor: boolean }

// The Brain's skills a coworker uses, or the ones it does not use yet with `used: false`, the latter
// saying whether an admin locked joining them.
export async function listBrainSkillSummariesFor(agentId: string, used = true): Promise<(SkillSummary & { editor: boolean; joinLocked: boolean })[]> {
    const summaries = await listBrainSkillSummaries().catch(() => [])
    const [meta, spaceId] = await Promise.all([readMeta(), agentSpaceId(agentId).catch(() => null)])
    return summaries
        .filter(skill => usesBrainSkill(meta[skill.slug]?.audience, agentId, spaceId) === used)
        .map(skill => ({ ...skill, editor: meta[skill.slug]?.editors?.includes(agentId) ?? false, joinLocked: meta[skill.slug]?.joinLocked ?? false }))
}

export async function brainSkillUsableBy(agentId: string, slug: string): Promise<boolean> {
    if (!brainSkillExists(slug)) return false
    await guardBrainSkills()
    const meta = await readMeta()
    return usesBrainSkill(meta[slug]?.audience, agentId, await agentSpaceId(agentId).catch(() => null))
}

// What a coworker can use: its own skills, then the Brain's it is in the audience of and has no skill
// of its own under.
export async function listUsableSkillSummaries(agentId: string): Promise<UsableSkillSummary[]> {
    const own = await listSkillSummaries(agentId)
    const taken = new Set(own.map(skill => skill.slug))
    const brain = (await listBrainSkillSummariesFor(agentId)).filter(skill => !taken.has(skill.slug))
    return [...own.map(skill => ({ ...skill, fromBrain: false, editor: false })), ...brain.map(skill => ({ slug: skill.slug, name: skill.name, description: skill.description, editor: skill.editor, fromBrain: true }))]
}

// A renamed coworker's `@handle` moves in every skill of the Brain that names it, each change a version
// of its own so the history says why the text moved.
export function rewriteBrainSkillMentions(rewrite: (text: string) => string, author: string | null): Promise<void> {
    return changeSkills(async () => {
        const shelf = brainSkillShelf()
        for (const { slug } of await listShelfSkillSummaries(shelf)) {
            const path = resolve(shelfSkillDir(shelf, slug), 'SKILL.md')
            const text = await readFile(path, 'utf8')
            const next = rewrite(text)
            if (next === text) continue
            await writeFileAtomic(path, next)
            await recordSkillVersion(slug, author)
        }
    })
}

// A renamed coworker keeps the skills it put in the Brain, as it keeps its pages.
export function reattributeBrainSkills(from: string, to: string): Promise<void> {
    return changeSkills(async () => {
        const meta = await readMeta()
        const touched = Object.entries(meta).filter(([, entry]) => entry.author === from)
        if (touched.length === 0) return
        for (const [slug, entry] of touched) meta[slug] = { ...entry, author: to }
        await writeMeta(meta)
    })
}
