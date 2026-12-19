import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { brainSkillAudienceSchema, type BrainSkill, type BrainSkillAudience } from '@rerun/contracts'
import { agentSpaceId } from '../brain/boxes.js'
import { brainSkillsDir } from '../config/paths.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { conflict, notFound } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { connectorSkillOwners } from '../services/registry.js'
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

// Who put each skill in the Brain, when, who uses it and which coworkers may change what it says, by
// slug. A dotfile, so the listing (folders holding a SKILL.md) never shows it. An entry without an
// audience (every one written before it existed) is used by the whole workspace, and one without
// editors is written by people only, so a data-dir restored from then reads as it did.
const META_FILE = '.brain-skills.json'
const metaSchema = z.record(
    z.string(),
    z.object({ author: z.string().nullable(), addedAt: z.string(), audience: brainSkillAudienceSchema.optional(), editors: z.array(z.string()).optional() })
)
type BrainSkillsMeta = z.infer<typeof metaSchema>

const metaPath = () => resolve(brainSkillsDir(), META_FILE)
const LOCK = 'brain-skills'

async function readMeta(): Promise<BrainSkillsMeta> {
    if (!existsSync(metaPath())) return {}
    try {
        return metaSchema.parse(JSON.parse(await readFile(metaPath(), 'utf8')))
    } catch {
        return {}
    }
}

async function writeMeta(meta: BrainSkillsMeta): Promise<void> {
    await mkdir(brainSkillsDir(), { recursive: true })
    await writeFileAtomic(metaPath(), `${JSON.stringify(meta, null, 4)}\n`)
}

async function withMeta(skill: Skill, meta: BrainSkillsMeta): Promise<BrainSkill> {
    const changed = await stat(resolve(shelfSkillDir(brainSkillShelf(), skill.slug), 'SKILL.md'))
    const entry = meta[skill.slug]
    return { ...skill, author: entry?.author ?? null, addedAt: entry?.addedAt ?? changed.birthtime.toISOString(), updatedAt: changed.mtime.toISOString(), audience: entry?.audience ?? null, editors: entry?.editors ?? [] }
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
    const meta = await readMeta()
    return Promise.all((await listShelfSkills(brainSkillShelf())).map(skill => withMeta(skill, meta)))
}

export function listBrainSkillSummaries(): Promise<SkillSummary[]> {
    return listShelfSkillSummaries(brainSkillShelf())
}

export async function readBrainSkill(slug: string): Promise<BrainSkill> {
    if (!brainSkillExists(slug)) throw notFound('skill')
    return withMeta(await readShelfSkill(brainSkillShelf(), slug), await readMeta())
}

export function createBrainSkill(input: { name: string; description: string; body: string; author: string }): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
        const slug = (await skillSlugFor(brainSkillShelf(), input.name)) || `skill-${newId().slice(0, 8)}`
        const taken = brainSkillExists(slug) || (await listBrainSkillSummaries()).some(skill => skill.name === input.name)
        if (taken) throw conflict(`A skill named "${input.name}" is already in the Brain`)
        await writeShelfSkillFolder(brainSkillShelf(), { slug, name: input.name, description: input.description, body: input.body, files: [] })
        const meta = await readMeta()
        await writeMeta({ ...meta, [slug]: { author: input.author, addedAt: new Date().toISOString(), audience: null } })
        return readBrainSkill(slug)
    })
}

export function setBrainSkillAudience(slug: string, audience: BrainSkillAudience): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        const meta = await readMeta()
        const entry = meta[slug] ?? { author: null, addedAt: new Date().toISOString() }
        await writeMeta({ ...meta, [slug]: { ...entry, audience: normaliseAudience(audience) } })
        return readBrainSkill(slug)
    })
}

// Only the content: an editor never changes who uses the skill, nor removes it.
export function setBrainSkillEditors(slug: string, editors: string[]): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        const meta = await readMeta()
        const entry = meta[slug] ?? { author: null, addedAt: new Date().toISOString() }
        await writeMeta({ ...meta, [slug]: { ...entry, editors: dedupe(editors) } })
        return readBrainSkill(slug)
    })
}

export async function brainSkillEditableBy(agentId: string, slug: string): Promise<boolean> {
    if (!brainSkillExists(slug)) return false
    return (await readMeta())[slug]?.editors?.includes(agentId) ?? false
}

// A coworker that needs a skill of the Brain takes it itself: it is named in the audience, which a
// person sees in the Brain and can take back.
export function joinBrainSkill(slug: string, agentId: string): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        const meta = await readMeta()
        const entry = meta[slug] ?? { author: null, addedAt: new Date().toISOString() }
        const audience = entry.audience
        if (audience && !usesBrainSkill(audience, agentId, await agentSpaceId(agentId))) {
            await writeMeta({ ...meta, [slug]: { ...entry, audience: { boxes: audience.boxes, coworkers: [...audience.coworkers, agentId] } } })
        }
        return readBrainSkill(slug)
    })
}

export function updateBrainSkill(slug: string, patch: { description?: string; body?: string }): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
        const current = await readBrainSkill(slug)
        await writeShelfSkillFolder(brainSkillShelf(), { slug, name: current.name, description: patch.description ?? current.description, body: patch.body ?? current.body, files: [] })
        return readBrainSkill(slug)
    })
}

export function writeBrainSkillFile(slug: string, path: string, content: string): Promise<void> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await writeShelfSkillFile(brainSkillShelf(), slug, path, content)
    })
}

export function deleteBrainSkillFile(slug: string, path: string): Promise<void> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await deleteShelfSkillFile(brainSkillShelf(), slug, path)
    })
}

export function deleteBrainSkill(slug: string): Promise<void> {
    return withKeyedLock(LOCK, async () => {
        if (!brainSkillExists(slug)) throw notFound('skill')
        await deleteShelfSkill(brainSkillShelf(), slug)
        const { [slug]: _removed, ...meta } = await readMeta()
        await writeMeta(meta)
    })
}

// The coworker's own skill moves into the Brain with its files: it leaves the coworker's folder, so
// the coworker reads the Brain's copy like every other one. A skill an app installed stays the app's.
// With no audience the skill goes to the whole workspace; a list always keeps the coworker it came
// from, which would otherwise lose a skill it just had.
export function shareAgentSkillToBrain(agentId: string, slug: string, author: string, audience?: BrainSkillAudience): Promise<BrainSkill> {
    return withKeyedLock(LOCK, async () => {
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
        const meta = await readMeta()
        const kept = audience ? normaliseAudience({ boxes: audience.boxes, coworkers: [agentId, ...audience.coworkers] }) : null
        await writeMeta({ ...meta, [slug]: { author, addedAt: new Date().toISOString(), audience: kept } })
        await deleteShelfSkill(own, slug)
        return readBrainSkill(slug)
    })
}

// `editor`: a skill of the Brain this coworker may change the content of.
export type UsableSkillSummary = SkillSummary & { fromBrain: boolean; editor: boolean }

// Load the Brain once. A local skill shadows the same slug in both the usable and joinable lists.
export async function skillCatalog(agentId: string) {
    const [own, brain, meta, spaceId] = await Promise.all([listSkillSummaries(agentId), listBrainSkillSummaries().catch(() => []), readMeta(), agentSpaceId(agentId).catch(() => null)])
    const taken = new Set(own.map(skill => skill.slug))
    const usable: UsableSkillSummary[] = own.map(skill => ({ ...skill, fromBrain: false, editor: false }))
    const joinable: UsableSkillSummary[] = []
    for (const skill of brain) {
        if (taken.has(skill.slug)) continue
        const entry = meta[skill.slug]
        const list = usesBrainSkill(entry?.audience, agentId, spaceId) ? usable : joinable
        list.push({ ...skill, fromBrain: true, editor: entry?.editors?.includes(agentId) ?? false })
    }
    return { usable, joinable }
}

export async function brainSkillUsableBy(agentId: string, slug: string): Promise<boolean> {
    if (!brainSkillExists(slug)) return false
    const meta = await readMeta()
    return usesBrainSkill(meta[slug]?.audience, agentId, await agentSpaceId(agentId).catch(() => null))
}

// What a coworker can use: its own skills, then the Brain's it is in the audience of and has no skill
// of its own under.
export async function listUsableSkillSummaries(agentId: string): Promise<UsableSkillSummary[]> {
    return (await skillCatalog(agentId)).usable
}

export async function brainSkillMarkdownFiles(): Promise<string[]> {
    const shelf = brainSkillShelf()
    return (await listShelfSkillSummaries(shelf)).map(skill => resolve(shelfSkillDir(shelf, skill.slug), 'SKILL.md'))
}

// A renamed coworker keeps the skills it put in the Brain, as it keeps its pages.
export function reattributeBrainSkills(from: string, to: string): Promise<void> {
    return withKeyedLock(LOCK, async () => {
        const meta = await readMeta()
        const touched = Object.entries(meta).filter(([, entry]) => entry.author === from)
        if (touched.length === 0) return
        for (const [slug, entry] of touched) meta[slug] = { ...entry, author: to }
        await writeMeta(meta)
    })
}
