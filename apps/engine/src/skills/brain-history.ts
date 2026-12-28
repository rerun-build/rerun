import { createHash } from 'node:crypto'
import { existsSync, type Dirent } from 'node:fs'
import { lstat, mkdir, readdir, readFile, readlink, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { MAX_SKILL_FILE_BYTES, MAX_SKILL_FOLDER_BYTES, type BrainSkillRevision, type BrainSkillRevisionContent, type BrainSkillRevisionKind } from '@rerun/contracts'
import { textHash } from '../brain/chunks.js'
import { brainSkillsDir, pathSegment } from '../config/paths.js'
import { getBrainDb } from '../db/brainDb.js'
import { isPathGone } from '../lib/errors.js'
import { newId, nowIso } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { parseFrontmatter } from '../lib/frontmatter.js'

// A coworker's shell runs as the engine's own user, with sudo: nothing on disk keeps it out of the
// skills of the Brain. What it changes there is put back instead. Every change made through the Brain
// is a version (the whole folder of the skill), the last one is what the skill must hold, and a folder
// that says something else is a change made outside the Brain: kept as a version of its own, then
// undone. It is a tripwire, not a wall: a coworker set on it can also reach brain.db.

const META_FILE = '.brain-skills.json'
const SKILL_FILE = 'SKILL.md'
// Beyond that many versions of a skill the oldest go; the one the skill must hold is the newest of them.
const KEPT_REVISIONS = 100
// The changes undone are counted apart, so a coworker that keeps trying never pushes the versions out.
const KEPT_UNDONE = 20

// `files`: each path to the hash of its content, every content kept once in `brain_skill_blobs`.
// `contents`: what was read, by hash, for the contents brain.db does not hold yet.
type Snapshot = { files: Record<string, string>; contents: Map<string, Buffer>; hash: string }

export type OutsideChanges = { skills: string[]; meta: boolean }

const skillFolder = (slug: string) => resolve(brainSkillsDir(), pathSegment(slug, 'skill slug'))
export const brainSkillsMetaPath = () => resolve(brainSkillsDir(), META_FILE)
const stagingDir = () => resolve(brainSkillsDir(), '.staging')
const contentHash = (content: Buffer) => createHash('sha256').update(content).digest('hex')

function missingIsEmpty(err: unknown): Dirent[] {
    if (isPathGone(err)) return []
    throw err
}

// Every entry of the folder, links included so one planted there is seen, by path.
async function walk(dir: string, prefix: string, visit: (path: string, full: string, kind: 'file' | 'link' | 'other') => Promise<void>): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(missingIsEmpty)
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full, path, visit)
        else await visit(path, full, entry.isFile() ? 'file' : entry.isSymbolicLink() ? 'link' : 'other')
    }
}

// A file larger than a skill may hold is never read: it counts in the hash by its size, stays out of
// the version, and goes with the undo like any other change.
async function snapshotOf(slug: string): Promise<Snapshot | null> {
    const dir = skillFolder(slug)
    if (!existsSync(dir)) return null
    const files: Record<string, string> = {}
    const contents = new Map<string, Buffer>()
    const strays: string[] = []
    let total = 0
    await walk(dir, '', async (path, full, kind) => {
        if (kind !== 'file') {
            strays.push(`${kind}:${path}->${kind === 'link' ? await readlink(full).catch(() => '') : ''}`)
            return
        }
        const { size } = await lstat(full)
        if (size > MAX_SKILL_FILE_BYTES || total + size > MAX_SKILL_FOLDER_BYTES) {
            strays.push(`big:${path}:${size}`)
            return
        }
        total += size
        const content = await readFile(full)
        const hash = contentHash(content)
        files[path] = hash
        contents.set(hash, content)
    })
    return { files, contents, hash: hashOf(files, strays) }
}

function hashOf(files: Record<string, string>, strays: string[] = []): string {
    return textHash([...Object.keys(files).sort().map(path => `${path}\0${files[path]}`), ...strays].join('\n'))
}

const emptySnapshot = (): Snapshot => ({ files: {}, contents: new Map(), hash: hashOf({}) })

// Cheap to read at every turn: sizes and times only. The full hash is taken once they move.
async function fingerprintOf(slug: string): Promise<string> {
    const lines: string[] = []
    await walk(skillFolder(slug), '', async (path, full) => {
        const info = await lstat(full).catch(() => null)
        lines.push(`${path}:${info?.size ?? -1}:${info?.mtimeMs ?? -1}`)
    })
    return lines.join('\n')
}

// The fingerprint a skill's folder had when it last matched its version, by slug.
const verified = new Map<string, { fingerprint: string; hash: string }>()

async function markVerified(slug: string, hash: string): Promise<void> {
    if (existsSync(skillFolder(slug))) verified.set(slug, { fingerprint: await fingerprintOf(slug), hash })
    else verified.delete(slug)
}

async function knownBlobs(hashes: string[]): Promise<Set<string>> {
    if (hashes.length === 0) return new Set()
    const client = await getBrainDb()
    const rs = await client.execute({ sql: `SELECT hash FROM brain_skill_blobs WHERE hash IN (${hashes.map(() => '?').join(', ')})`, args: hashes })
    return new Set(rs.rows.map(row => String(row.hash)))
}

async function readBlobs(hashes: string[]): Promise<Map<string, Buffer>> {
    const unique = [...new Set(hashes)]
    if (unique.length === 0) return new Map()
    const client = await getBrainDb()
    const rs = await client.execute({ sql: `SELECT hash, content FROM brain_skill_blobs WHERE hash IN (${unique.map(() => '?').join(', ')})`, args: unique })
    return new Map(rs.rows.map(row => [String(row.hash), Buffer.from(row.content as ArrayBuffer)]))
}

// The contents no version names any more.
async function collectBlobs(): Promise<void> {
    const client = await getBrainDb()
    await client.execute('DELETE FROM brain_skill_blobs WHERE hash NOT IN (SELECT j.value FROM brain_skill_revisions r, json_each(r.files_json) j)')
}

async function writeSnapshot(slug: string, files: Record<string, string>): Promise<void> {
    const blobs = await readBlobs(Object.values(files))
    const staged = resolve(stagingDir(), newId())
    try {
        await mkdir(staged, { recursive: true })
        for (const [path, hash] of Object.entries(files)) {
            const target = resolve(staged, path)
            const content = blobs.get(hash)
            if (!target.startsWith(`${staged}/`) || !content) continue
            await mkdir(dirname(target), { recursive: true })
            await writeFile(target, content)
        }
        await rm(skillFolder(slug), { recursive: true, force: true })
        await rename(staged, skillFolder(slug))
    } finally {
        await rm(staged, { recursive: true, force: true })
    }
}

type RevisionRow = { id: string; slug: string; hash: string; author: string | null; kind: BrainSkillRevisionKind; createdAt: string }

function toRevision(row: Record<string, unknown>): RevisionRow {
    return {
        id: String(row.id),
        slug: String(row.slug),
        hash: String(row.hash),
        author: row.author == null ? null : String(row.author),
        kind: String(row.kind) as BrainSkillRevisionKind,
        createdAt: String(row.created_at),
    }
}

// The version each skill must hold: its newest one made through the Brain.
async function heldVersions(): Promise<Map<string, RevisionRow>> {
    const client = await getBrainDb()
    const rs = await client.execute(`
        SELECT r.id, r.slug, r.hash, r.author, r.kind, r.created_at FROM brain_skill_revisions r
        WHERE r.rowid = (SELECT r2.rowid FROM brain_skill_revisions r2 WHERE r2.slug = r.slug AND r2.kind != 'outside' ORDER BY r2.created_at DESC, r2.rowid DESC LIMIT 1)`)
    return new Map(rs.rows.map(row => [String(row.slug), toRevision(row)]))
}

async function newestRevision(slug: string): Promise<RevisionRow | null> {
    const client = await getBrainDb()
    const rs = await client.execute({ sql: 'SELECT id, slug, hash, author, kind, created_at FROM brain_skill_revisions WHERE slug = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', args: [slug] })
    return rs.rows[0] ? toRevision(rs.rows[0]) : null
}

async function insertRevision(slug: string, snapshot: Snapshot, author: string | null, kind: BrainSkillRevisionKind): Promise<void> {
    const client = await getBrainDb()
    const known = await knownBlobs([...snapshot.contents.keys()])
    for (const [hash, content] of snapshot.contents) {
        if (!known.has(hash)) await client.execute({ sql: 'INSERT OR IGNORE INTO brain_skill_blobs(hash, content) VALUES (?, ?)', args: [hash, content] })
    }
    await client.execute({
        sql: 'INSERT INTO brain_skill_revisions(id, slug, hash, files_json, author, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [newId(), slug, snapshot.hash, JSON.stringify(snapshot.files), author, kind, nowIso()],
    })
    let purged = 0
    for (const [undone, kept] of [
        [false, KEPT_REVISIONS],
        [true, KEPT_UNDONE],
    ] as const) {
        const rs = await client.execute({
            sql: `DELETE FROM brain_skill_revisions WHERE rowid IN (
                      SELECT rowid FROM brain_skill_revisions WHERE slug = ? AND (kind = 'outside') = ? ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
                  )`,
            args: [slug, undone ? 1 : 0, kept],
        })
        purged += rs.rowsAffected
    }
    if (purged > 0) await collectBlobs()
}

// Called by every change made through the Brain, under its lock, once the folder is on disk. A change
// that leaves the folder as its last version was adds nothing.
export async function recordSkillVersion(slug: string, author: string | null, kind: Exclude<BrainSkillRevisionKind, 'outside'> = 'write'): Promise<void> {
    const snapshot = await snapshotOf(slug)
    if (!snapshot) return
    if ((await heldVersions()).get(slug)?.hash !== snapshot.hash) await insertRevision(slug, snapshot, author, kind)
    await markVerified(slug, snapshot.hash)
}

export async function forgetSkillVersions(slug: string): Promise<void> {
    const client = await getBrainDb()
    await client.execute({ sql: 'DELETE FROM brain_skill_revisions WHERE slug = ?', args: [slug] })
    await collectBlobs()
    verified.delete(slug)
}

// Every version kept, which the purge bounds: the one the skill holds is always among them.
export async function listSkillVersions(slug: string): Promise<BrainSkillRevision[]> {
    const client = await getBrainDb()
    const rs = await client.execute({ sql: 'SELECT id, slug, hash, author, kind, created_at FROM brain_skill_revisions WHERE slug = ? ORDER BY created_at DESC, rowid DESC', args: [slug] })
    return rs.rows.map(toRevision)
}

async function readVersionFiles(slug: string, id: string): Promise<{ revision: RevisionRow; files: Record<string, string> } | null> {
    const client = await getBrainDb()
    const rs = await client.execute({ sql: 'SELECT * FROM brain_skill_revisions WHERE slug = ? AND id = ?', args: [slug, id] })
    const row = rs.rows[0]
    return row ? { revision: toRevision(row), files: JSON.parse(String(row.files_json)) as Record<string, string> } : null
}

export async function readSkillVersion(slug: string, id: string): Promise<BrainSkillRevisionContent | null> {
    const found = await readVersionFiles(slug, id)
    if (!found) return null
    const markdownHash = found.files[SKILL_FILE]
    const markdown = markdownHash ? (await readBlobs([markdownHash])).get(markdownHash) : undefined
    const { data, body } = markdown ? parseFrontmatter(markdown.toString('utf8'), { tolerant: true }) : { data: {}, body: '' }
    return {
        revision: found.revision,
        description: typeof data.description === 'string' ? data.description : '',
        body: body.trim(),
        files: Object.keys(found.files)
            .filter(path => path !== SKILL_FILE)
            .sort(),
        restorable: markdown !== undefined,
    }
}

// The hash the skill's folder has now, for a restore that must land on the version a person read.
export async function currentSkillHash(slug: string): Promise<string | null> {
    return (await snapshotOf(slug))?.hash ?? null
}

// Puts the folder back to a version. A version with no SKILL.md (a folder emptied or deleted outside
// the Brain) is not a skill to restore.
export async function restoreSkillVersion(slug: string, id: string, author: string): Promise<'restored' | 'not-found' | 'no-skill-file'> {
    const found = await readVersionFiles(slug, id)
    if (!found) return 'not-found'
    if (!found.files[SKILL_FILE]) return 'no-skill-file'
    await writeSnapshot(slug, found.files)
    await recordSkillVersion(slug, author, 'restore')
    return 'restored'
}

async function readMetaText(): Promise<string> {
    return existsSync(brainSkillsMetaPath()) ? readFile(brainSkillsMetaPath(), 'utf8') : ''
}

async function heldMeta(): Promise<string | null> {
    const client = await getBrainDb()
    const rs = await client.execute('SELECT content FROM brain_skill_meta WHERE id = 1')
    return rs.rows[0] ? String(rs.rows[0].content) : null
}

async function holdMeta(content: string): Promise<void> {
    const client = await getBrainDb()
    await client.execute({
        sql: 'INSERT INTO brain_skill_meta(id, content, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at',
        args: [content, nowIso()],
    })
}

// Called with the text the Brain just wrote to its meta file, under its lock.
export const recordMetaWritten = (content: string) => holdMeta(content)

async function skillFoldersOnDisk(): Promise<string[]> {
    const entries = await readdir(brainSkillsDir(), { withFileTypes: true }).catch(missingIsEmpty)
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && existsSync(resolve(brainSkillsDir(), entry.name, SKILL_FILE))).map(entry => entry.name)
}

// An engine that starts finds the skills as they were left while it was not watching: a data-dir from
// before the versions, an older engine put back over it (which writes the skills without keeping
// versions), a restore of the machine, a crash. That is taken in as their new version rather than
// undone, so no work goes: a person restores an older one from the history if it should not stay.
async function adoptDisk(): Promise<void> {
    const held = await heldVersions()
    const onDisk = new Set(await skillFoldersOnDisk())
    for (const slug of new Set([...held.keys(), ...onDisk])) {
        if (!onDisk.has(slug)) {
            await forgetSkillVersions(slug)
            continue
        }
        const snapshot = await snapshotOf(slug)
        if (!snapshot) continue
        const version = held.get(slug)
        if (version?.hash !== snapshot.hash) {
            if (version) logger.info({ slug }, 'brain skills: taking in a change made while the engine was not running')
            await insertRevision(slug, snapshot, null, 'baseline')
        }
        await markVerified(slug, snapshot.hash)
    }
    await holdMeta(await readMetaText())
}

let adopted = false

// Compares every skill of the Brain, and the file saying who uses and edits them, with what the Brain
// last wrote, and puts back what changed. `author` is the coworker whose command just ran, when the
// change is known to come from it. Call it under the Brain's lock.
export async function undoOutsideChanges(author: string | null): Promise<OutsideChanges> {
    if (!adopted) {
        await adoptDisk()
        adopted = true
        return { skills: [], meta: false }
    }
    const held = await heldVersions()
    const slugs = new Set([...held.keys(), ...(await skillFoldersOnDisk())])
    const undone: string[] = []
    for (const slug of slugs) {
        const version = held.get(slug)
        const seen = verified.get(slug)
        if (version && seen?.hash === version.hash && existsSync(skillFolder(slug)) && seen.fingerprint === (await fingerprintOf(slug))) continue
        const snapshot = await snapshotOf(slug)
        if (version && snapshot?.hash === version.hash) {
            await markVerified(slug, version.hash)
            continue
        }
        undone.push(slug)
        // A skill folder created outside the Brain was never a skill: it goes, with nothing to restore.
        if (!version) {
            await rm(skillFolder(slug), { recursive: true, force: true })
            verified.delete(slug)
            continue
        }
        const attempt = snapshot ?? emptySnapshot()
        const newest = await newestRevision(slug)
        if (newest?.kind !== 'outside' || newest.hash !== attempt.hash) await insertRevision(slug, attempt, author, 'outside')
        const kept = await readVersionFiles(slug, version.id)
        if (kept) await writeSnapshot(slug, kept.files)
        await markVerified(slug, version.hash)
    }
    const meta = await heldMeta()
    const disk = await readMetaText()
    if (meta === null) await holdMeta(disk)
    const metaChanged = meta !== null && meta !== disk
    if (metaChanged) {
        if (meta) await writeFile(brainSkillsMetaPath(), meta, 'utf8')
        else await rm(brainSkillsMetaPath(), { force: true })
    }
    return { skills: undone.sort(), meta: metaChanged }
}
