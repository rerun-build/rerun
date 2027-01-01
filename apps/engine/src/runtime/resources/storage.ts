import { execFile } from 'node:child_process'
import { existsSync, statfsSync, statSync, truncateSync } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { CHAT_ATTACHMENTS_DIR, type CoworkerPart, type MachineStorage, type MachineStorageAnswer, type StorageItem, type StoragePlace, type StorageRef } from '@rerun/contracts'
import { listAgentIdsOnDisk } from '../../agents/loader.js'
import { agentsDir, configPath, brainDbDir, brainDir, brainSkillsDir, dataDir, sharedDbDir, sharedDir } from '../../config/paths.js'
import { badRequest } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { resolveWithin } from '../../tools/sandbox.js'
import { detectLayout } from '../layout.js'
import { cleanRegenerableCaches, cleanRunner, FULL_CACHES, TIGHT_CACHES } from './disk.js'

const execFileAsync = promisify(execFile)

const WEEK_MS = 7 * 24 * 60 * 60_000
// Under this, a file or a folder is never listed on its own: it still counts in its place.
const MIN_ITEM_BYTES = 1024 ** 2
const LARGEST_PER_PLACE = 20
const STORAGE_TTL_MS = 10 * 60_000
// Entries of one folder read side by side; nested folders multiply it, so it stays small.
const WALK_BATCH = 8
// The size the vacuum aims at. Active files count in it and the fresh ones fill it after a rotation,
// so a clearing keeps no archive: the journal starts over.
const JOURNAL_KEPT_MIB = 16
const JOURNAL_KEPT_BYTES = JOURNAL_KEPT_MIB * 1024 ** 2
// A vacuum only deletes archived files, and journald archives a file only once it is full: rotating
// first is what lets the journal really shrink.
const JOURNAL_CLEAR = ['journalctl', '--rotate', `--vacuum-size=${JOURNAL_KEPT_MIB}M`]

// A cache listed once: `.npm` already holds `.npm/_cacache`.
export const STORAGE_CACHES = [...TIGHT_CACHES, ...FULL_CACHES].filter((cache, _, all) => !all.some(other => other !== cache && cache.startsWith(`${other}/`)))

type Node = { name: string; bytes: number; grewBytes: number; mtimeMs: number; folder: boolean; children: Node[] }

// `skip`: folders another place counts, left out where they are met inside the folder walked.
type WalkContext = { device: number; seen: Set<string>; since: number; skip: Set<string> }

// Like `du -x`: the blocks really taken, a hard link counted once, no symbolic link followed, no other
// file system entered. Children under MIN_ITEM_BYTES are summed into their folder, not kept.
async function walk(path: string, ctx: WalkContext, name = ''): Promise<Node | null> {
    const stats = await lstat(path).catch(() => null)
    if (!stats || stats.dev !== ctx.device) return null
    const bytes = stats.blocks * 512
    if (!stats.isDirectory()) {
        if (stats.nlink > 1) {
            const key = `${stats.dev}:${stats.ino}`
            if (ctx.seen.has(key)) return null
            ctx.seen.add(key)
        }
        return { name, bytes, grewBytes: stats.mtimeMs >= ctx.since ? bytes : 0, mtimeMs: stats.mtimeMs, folder: false, children: [] }
    }
    const node: Node = { name, bytes, grewBytes: 0, mtimeMs: stats.mtimeMs, folder: true, children: [] }
    const entries = (await readdir(path).catch(() => [] as string[])).filter(entry => !ctx.skip.has(resolve(path, entry)))
    for (let start = 0; start < entries.length; start += WALK_BATCH) {
        const children = await Promise.all(entries.slice(start, start + WALK_BATCH).map(entry => walk(resolve(path, entry), ctx, entry)))
        for (const item of children) {
            if (!item) continue
            node.bytes += item.bytes
            node.grewBytes += item.grewBytes
            node.mtimeMs = Math.max(node.mtimeMs, item.mtimeMs)
            if (item.bytes >= MIN_ITEM_BYTES) node.children.push(item)
        }
    }
    return node
}

const child = (node: Node | null, name: string) => node?.children.find(item => item.name === name) ?? null

// A folder that one child fills for more than half is opened on its children: the item worth showing is
// the deepest folder that holds its weight spread out (`scrapes/linkedin-leads-2026-12/`).
function itemsOf(node: Node | null, prefix = ''): { node: Node; path: string }[] {
    if (!node) return []
    return node.children.flatMap(item => {
        const path = prefix ? `${prefix}/${item.name}` : item.name
        const heaviest = item.children.reduce((max, next) => Math.max(max, next.bytes), 0)
        return item.folder && heaviest > item.bytes / 2 ? itemsOf(item, path) : [{ node: item, path }]
    })
}

const toItem = ({ node, path }: { node: Node; path: string }, action: StorageItem['action'], ref: StorageRef | null): StorageItem => ({
    path: node.folder ? `${path}/` : path,
    bytes: node.bytes,
    modifiedAt: new Date(node.mtimeMs).toISOString(),
    folder: node.folder,
    action,
    ref,
})

const largest = (items: StorageItem[]) => items.sort((a, b) => b.bytes - a.bytes).slice(0, LARGEST_PER_PLACE)

const total = (nodes: (Node | null)[]) => nodes.reduce((sum, node) => sum + (node?.bytes ?? 0), 0)
const grew = (nodes: (Node | null)[]) => nodes.reduce((sum, node) => sum + (node?.grewBytes ?? 0), 0)

// The whole folder as one item that cannot be freed from here: a database, the browser's sign-ins.
const wholeFolder = (node: Node | null, path: string): StorageItem[] => (node && node.bytes >= MIN_ITEM_BYTES ? [toItem({ node, path }, null, null)] : [])

type Coworker = { id: string; name: string; root: Node | null; uploads: Node | null }

const COWORKER_PART_DIRS: Record<CoworkerPart, string[]> = {
    files: ['workspace', 'published'],
    database: ['data'],
    memory: ['memory'],
    skills: ['skills'],
    browser: ['browser-profile', 'browser-fresh-profile'],
}

function coworkerPlace({ id, name, root, uploads }: Coworker): StoragePlace {
    const workspace = child(root, 'workspace')
    const files = workspace ? { ...workspace, children: workspace.children.filter(item => item.name !== CHAT_ATTACHMENTS_DIR) } : null
    const parts = (Object.keys(COWORKER_PART_DIRS) as CoworkerPart[]).map(part => ({
        part,
        bytes: COWORKER_PART_DIRS[part].reduce((sum, dir) => sum + (child(root, dir)?.bytes ?? 0), 0) - (part === 'files' ? (uploads?.bytes ?? 0) : 0),
    }))
    const items = [
        ...itemsOf(files).map(item => toItem({ ...item, path: `workspace/${item.path}` }, 'delete', { root: 'agent', agentId: id, path: item.path })),
        ...wholeFolder(child(root, 'data'), 'data'),
        ...wholeFolder(child(root, 'memory'), 'memory'),
        ...wholeFolder(child(root, 'browser-profile'), 'browser-profile'),
    ]
    return {
        id: `coworker:${id}`,
        kind: 'coworker',
        bytes: Math.max(0, (root?.bytes ?? 0) - (uploads?.bytes ?? 0)),
        grewBytes: Math.max(0, (root?.grewBytes ?? 0) - (uploads?.grewBytes ?? 0)),
        coworker: { id, name },
        parts,
        largest: largest(items),
        clearable: false,
    }
}

function uploadsPlace(coworkers: Coworker[]): StoragePlace {
    const items = coworkers.flatMap(({ id, name, uploads }) =>
        itemsOf(uploads).map(item => toItem({ ...item, path: `${name}/${CHAT_ATTACHMENTS_DIR}/${item.path}` }, 'delete', { root: 'agent', agentId: id, path: `${CHAT_ATTACHMENTS_DIR}/${item.path}` })),
    )
    const nodes = coworkers.map(coworker => coworker.uploads)
    return { id: 'uploads', kind: 'uploads', bytes: total(nodes), grewBytes: grew(nodes), largest: largest(items), clearable: false }
}

type LogsReading = { bytes: number; canVacuum: boolean }

const JOURNAL_SIZE = /take up ([\d.]+)\s*([KMGT]?)/i
const UNITS: Record<string, number> = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }

export function parseJournalDiskUsage(output: string): number | null {
    const match = JOURNAL_SIZE.exec(output)
    return match ? Math.round(Number(match[1]) * UNITS[match[2]!.toUpperCase()]!) : null
}

// The journal of systemd, where the engine and the commands log, read only when it sits on the disk of
// the data-dir. Clearing it needs sudo: a self-hosted service often has none, and then only update.log goes.
async function readJournal(device: number): Promise<LogsReading> {
    if (statSync('/var/log/journal', { throwIfNoEntry: false })?.dev !== device) return { bytes: 0, canVacuum: false }
    const usage = await execFileAsync('journalctl', ['--disk-usage'], { timeout: 10_000 })
        .catch(() => execFileAsync('sudo', ['-n', 'journalctl', '--disk-usage'], { timeout: 10_000 }))
        .then(({ stdout }) => parseJournalDiskUsage(stdout) ?? 0)
        .catch(() => 0)
    const canVacuum = await execFileAsync('sudo', ['-n', '-l', ...JOURNAL_CLEAR], { timeout: 10_000 })
        .then(() => true)
        .catch(() => false)
    return { bytes: usage, canVacuum }
}

const updateLogPath = () => resolve(dataDir(), 'update.log')

export type StorageSources = {
    home: string
    now: () => number
    statfs: (path: string) => { freeBytes: number; totalBytes: number } | null
    journal: (device: number) => Promise<LogsReading>
    rerunDirs: () => Promise<string[] | null>
}

// What Rerun put on the machine outside its data-dir: its releases with the disk reserve, and the Chromium its
// browser runs with the ffmpeg that comes along, which sit among the ones the coworkers installed. Null anywhere but on a machine given to Rerun: in a
// checkout or a container, the home may be someone's own, and nothing there is said to be the coworkers'.
async function readRerunDirs(): Promise<string[] | null> {
    const layout = detectLayout()
    if (layout.kind !== 'release') return null
    try {
        const { chromium } = await import('patchright')
        const browser = resolve(chromium.executablePath(), '..', '..')
        const browsers = dirname(browser)
        const ffmpeg = (await readdir(browsers).catch(() => [])).filter(name => name.startsWith('ffmpeg-'))
        return [layout.root, browser, ...ffmpeg.map(name => resolve(browsers, name))]
    } catch (err) {
        logger.warn({ err }, 'chromium of the engine not found: counted with the home')
        return [layout.root]
    }
}

const defaultSources = (): StorageSources => ({
    home: homedir(),
    now: () => Date.now(),
    statfs: path => {
        try {
            const stats = statfsSync(path)
            return { freeBytes: Number(stats.bavail) * Number(stats.bsize), totalBytes: Number(stats.blocks) * Number(stats.bsize) }
        } catch {
            return null
        }
    },
    journal: readJournal,
    rerunDirs: readRerunDirs,
})

// Walks the data-dir, then the service's home around it: what each place holds, its largest files and
// folders, and what was written there this week. What nothing here counts is the system: the operating
// system with its packages, and Rerun with what it keeps in the data-dir (its database, the connections, its tools).
export async function measureStorage(sources: StorageSources = defaultSources()): Promise<MachineStorage> {
    const now = sources.now()
    const disk = sources.statfs(dataDir())
    const device = statSync(dataDir()).dev
    const rerunDirs = await sources.rerunDirs()
    const agentIds = await listAgentIdsOnDisk()
    const countedInDataDir = [...agentIds.map(id => resolve(agentsDir(), id)), sharedDir(), sharedDbDir(), brainDir(), brainSkillsDir(), brainDbDir(), updateLogPath()]
    const skip = new Set([resolve(dataDir()), ...countedInDataDir, ...STORAGE_CACHES.map(cache => resolve(sources.home, cache)), ...(rerunDirs ?? [])])
    const ctx: WalkContext = { device, seen: new Set(), since: now - WEEK_MS, skip }

    const coworkers: Coworker[] = []
    for (const id of agentIds) {
        const root = await walk(resolve(agentsDir(), id), ctx)
        const name = await readFile(configPath(id), 'utf8').then(text => String(JSON.parse(text).name ?? id), () => id)
        coworkers.push({ id, name, root, uploads: child(child(root, 'workspace'), CHAT_ATTACHMENTS_DIR) })
    }

    const shared = await walk(sharedDir(), ctx)
    const sharedDb = await walk(sharedDbDir(), ctx)
    const brain = [await walk(brainDir(), ctx), await walk(brainSkillsDir(), ctx), await walk(brainDbDir(), ctx)]
    const caches = await Promise.all(STORAGE_CACHES.map(async cache => ({ cache, node: await walk(resolve(sources.home, cache), ctx) })))
    const home = rerunDirs && (await walk(sources.home, ctx))
    const rerun = rerunDirs && (await Promise.all([...rerunDirs, dataDir()].map(dir => walk(dir, ctx))))
    const journal = await sources.journal(device)
    const updateLog = statSync(updateLogPath(), { throwIfNoEntry: false })
    const updateLogBytes = updateLog ? updateLog.blocks * 512 : 0

    const places: StoragePlace[] = [
        ...coworkers.map(coworkerPlace),
        uploadsPlace(coworkers),
        {
            id: 'shared',
            kind: 'shared',
            bytes: total([shared, sharedDb]),
            grewBytes: grew([shared, sharedDb]),
            largest: largest([...itemsOf(shared).map(item => toItem({ ...item, path: `shared/${item.path}` }, 'delete', { root: 'shared', path: item.path })), ...wholeFolder(sharedDb, 'shared-db')]),
            clearable: false,
        },
        {
            id: 'brain',
            kind: 'brain',
            bytes: total(brain),
            grewBytes: grew(brain),
            largest: largest(brain.flatMap((node, index) => itemsOf(node).map(item => toItem({ ...item, path: `${['brain', 'brain-skills', 'brain-db'][index]}/${item.path}` }, null, null)))),
            clearable: false,
        },
        {
            id: 'caches',
            kind: 'caches',
            bytes: total(caches.map(({ node }) => node)),
            grewBytes: grew(caches.map(({ node }) => node)),
            largest: largest(caches.flatMap(({ cache, node }) => (node && node.bytes >= MIN_ITEM_BYTES ? [toItem({ node, path: `~/${cache}` }, 'clear', { root: 'caches', cache })] : []))),
            clearable: caches.some(({ node }) => (node?.bytes ?? 0) > 0),
        },
        {
            id: 'home',
            kind: 'home',
            bytes: total([home]),
            grewBytes: grew([home]),
            largest: largest(itemsOf(home, '~').map(item => toItem(item, null, null))),
            clearable: false,
        },
        {
            id: 'logs',
            kind: 'logs',
            bytes: journal.bytes + updateLogBytes,
            grewBytes: 0,
            largest: [],
            clearable: (journal.canVacuum && journal.bytes > JOURNAL_KEPT_BYTES) || updateLogBytes > 0,
        },
    ]
    const totalBytes = disk?.totalBytes ?? 0
    const usedBytes = disk ? Math.max(0, disk.totalBytes - disk.freeBytes) : places.reduce((sum, place) => sum + place.bytes, 0)
    const counted = places.reduce((sum, place) => sum + place.bytes, 0)
    const systemBytes = Math.max(0, usedBytes - counted)
    places.push({ id: 'system', kind: 'system', bytes: systemBytes, grewBytes: 0, largest: [], clearable: false, ...(rerun && { rerunBytes: Math.min(systemBytes, total(rerun)) }) })
    return { diskBytes: totalBytes, usedBytes, measuredAt: new Date(now).toISOString(), places: places.filter(place => place.bytes > 0 || place.kind === 'coworker') }
}

// One measure at a time, kept 10 minutes: walking a full disk takes seconds, the page asks every few.
let latest: MachineStorage | null = null
let running: Promise<void> | null = null
// Asked fresh while a measure runs, right after something was freed: that measure may have walked past
// it, so another one follows, and `measuring` stays true until it ends.
let again = false

function startMeasure(sources?: StorageSources) {
    again = false
    running = measureStorage(sources)
        .then(storage => void (latest = storage))
        .catch(err => logger.warn({ err }, 'storage not measured'))
        .finally(() => {
            running = null
            if (again) startMeasure(sources)
        })
}

export function storageReading({ fresh = false, sources }: { fresh?: boolean; sources?: StorageSources } = {}): MachineStorageAnswer {
    const stale = !latest || Date.now() - Date.parse(latest.measuredAt) >= STORAGE_TTL_MS
    if (running) again ||= fresh
    else if (fresh || stale) startMeasure(sources)
    return { storage: latest, measuring: running !== null }
}

// For the tests: wait for the measures the last readings started.
export const settleStorage = async () => {
    while (running) await running
}

// Empties every cache, one of them, or the logs. A cache is only ever one of STORAGE_CACHES: never a
// path the caller wrote. Returns what the disk gained.
export async function clearStorage(target: 'caches' | 'logs', cache: string | undefined, sources: StorageSources = defaultSources()): Promise<number> {
    const freeBytes = () => sources.statfs(dataDir())?.freeBytes ?? null
    const before = freeBytes()
    if (target === 'caches' && cache) {
        if (!(STORAGE_CACHES as readonly string[]).includes(cache)) throw badRequest(`Unknown cache: ${cache}`)
        await cleanRunner(freeBytes).remove(resolveWithin(sources.home, cache))
    } else if (target === 'caches') {
        await cleanRegenerableCaches('full', cleanRunner(freeBytes), sources.home)
    } else {
        await execFileAsync('sudo', ['-n', ...JOURNAL_CLEAR], { timeout: 60_000 }).catch(err => logger.warn({ err }, 'journal not vacuumed'))
        if (existsSync(updateLogPath())) truncateSync(updateLogPath(), 0)
    }
    const after = freeBytes()
    storageReading({ fresh: true, sources })
    return before === null || after === null ? 0 : Math.max(0, after - before)
}
