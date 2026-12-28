import { mkdir, readFile } from 'node:fs/promises'
import { z } from 'zod'
import { activeScreenGrants, MCP_LAUNCHES_MAX, remoteCapabilitySchema, sameMcpLaunch, SCREEN_GRANTS_MAX, remoteComputerIdentitySchema, remoteComputerSettingsSchema, remoteFactsSchema, type RemoteCapability, type RemoteComputerIdentity, type RemoteComputerRule, type RemoteComputerSettingsPatch, type RemoteFacts, type RemoteMcpLaunchGrant, type RemoteScreenGrant, type McpLaunch } from '@rerun/contracts'
import { remoteComputersPath, remoteDir } from '../config/paths.js'
import { env } from '../config/env.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { newId } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'
import { signatureOf, signedWith } from '../lib/signed-ticket.js'

const settingsOrDefaults = z.preprocess(value => value ?? {}, remoteComputerSettingsSchema)

const storedComputerSchema = remoteComputerIdentitySchema.extend({
    settings: settingsOrDefaults,
    lastSeenAt: z.string().nullable().default(null),
    appVersion: z.string().nullable().default(null),
    protocol: z.number().nullable().default(null),
    capabilities: z.array(remoteCapabilitySchema.or(z.string())).default([]).transform(list => list.filter((c): c is RemoteCapability => remoteCapabilitySchema.safeParse(c).success)),
    facts: remoteFactsSchema.nullable().catch(null).default(null),
})
export type StoredComputer = z.infer<typeof storedComputerSchema>

const LOCK = 'remote-computers'

// The engine signs each computer with the box key, which the coworker's shell is not handed
// (child-env.ts). An entry rewritten behind the engine's back (to give a coworker Full access, say)
// has no valid signature, so it is read with these locked settings: nothing runs on that computer
// without a card until its owner sets it again (RER-1785). Defence in depth, not a boundary: the shell
// runs as the engine's user, and on a box with sudo it can read the key. An engine with no key skips
// the signature, like the HTTP API skips its bearer.
const LOCKED_SETTINGS = settingsOrDefaults.parse({ mode: 'ask', unattended: false })

// A stable serialization (keys sorted at every depth) so the signature does not depend on field order.
function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, inner) => {
        if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
            const record = inner as Record<string, unknown>
            return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]))
        }
        return inner
    })
}

// A file written by a newer engine or touched by hand keeps every computer this engine can still
// read; one it cannot is logged and left out rather than failing the whole list.
export function readComputers(): Promise<StoredComputer[]> {
    return readStoredComputers({ verify: true })
}

async function readStoredComputers({ verify }: { verify: boolean }): Promise<StoredComputer[]> {
    let raw: string
    try {
        raw = await readFile(remoteComputersPath(), 'utf8')
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw err
    }
    let entries: unknown
    try {
        entries = (JSON.parse(raw) as { computers?: unknown }).computers
    } catch {
        logger.warn({ path: remoteComputersPath() }, 'remote computers file unreadable: read as empty')
        return []
    }
    if (!Array.isArray(entries)) return []
    const key = verify ? env().RERUN_API_KEY : undefined
    return entries.flatMap(entry => {
        if (!entry || typeof entry !== 'object') return []
        const { sig, ...rest } = entry as Record<string, unknown>
        const parsed = storedComputerSchema.safeParse(rest)
        if (!parsed.success) {
            logger.warn({ issues: parsed.error.issues.length }, 'remote computer left out of the list: unreadable entry')
            return []
        }
        if (key && !signedWith(key, canonicalJson(rest), typeof sig === 'string' ? sig : undefined)) {
            logger.warn({ computerId: parsed.data.id }, 'remote computer settings not signed by this engine: locked until the hub syncs them')
            return [{ ...parsed.data, settings: LOCKED_SETTINGS }]
        }
        return [parsed.data]
    })
}

export async function getComputer(id: string): Promise<StoredComputer | null> {
    return (await readComputers()).find(computer => computer.id === id) ?? null
}

async function writeComputers(computers: StoredComputer[]): Promise<void> {
    await mkdir(remoteDir(), { recursive: true, mode: 0o700 })
    const key = env().RERUN_API_KEY
    const entries = computers.map(computer => (key ? { ...computer, sig: signatureOf(key, canonicalJson(computer)) } : computer))
    await writeFileAtomic(remoteComputersPath(), `${JSON.stringify({ computers: entries }, null, 4)}\n`, { mode: 0o600 })
}

// A data-dir restored onto another box comes with the signatures of the box key it left: signed again
// with this box's key, as the archive kept it, before the engine starts. Returns how many it signed.
export function resignComputers(): Promise<number> {
    return withKeyedLock(LOCK, async () => {
        const computers = await readStoredComputers({ verify: false })
        if (computers.length > 0) await writeComputers(computers)
        return computers.length
    })
}

function updateComputers<T>(change: (computers: StoredComputer[]) => { computers: StoredComputer[]; result: T }): Promise<T> {
    return withKeyedLock(LOCK, async () => {
        const { computers, result } = change(await readComputers())
        await writeComputers(computers)
        return result
    })
}

function blank(identity: RemoteComputerIdentity): StoredComputer {
    return storedComputerSchema.parse(identity)
}

function replaceOrAppend(computers: StoredComputer[], next: StoredComputer): StoredComputer[] {
    const index = computers.findIndex(computer => computer.id === next.id)
    return index === -1 ? [...computers, next] : computers.map((computer, i) => (i === index ? next : computer))
}

// The hub's word on who a computer is: its name and handle follow the hub, its settings only what is sent.
export function upsertComputer(identity: RemoteComputerIdentity, settings?: RemoteComputerSettingsPatch): Promise<StoredComputer> {
    return updateComputers(computers => {
        const current = computers.find(computer => computer.id === identity.id) ?? blank(identity)
        const next: StoredComputer = { ...current, handle: identity.handle, name: identity.name, settings: settingsOrDefaults.parse({ ...current.settings, ...settings }) }
        return { computers: replaceOrAppend(computers, next), result: next }
    })
}

export type ConnectionFacts = { appVersion: string; protocol: number; capabilities: RemoteCapability[]; facts: RemoteFacts; at: string }

export function recordConnection(identity: RemoteComputerIdentity, info: ConnectionFacts): Promise<StoredComputer> {
    return updateComputers(computers => {
        const current = computers.find(computer => computer.id === identity.id) ?? blank(identity)
        const next: StoredComputer = { ...current, handle: identity.handle, name: identity.name, appVersion: info.appVersion, protocol: info.protocol, capabilities: info.capabilities, facts: info.facts, lastSeenAt: info.at }
        return { computers: replaceOrAppend(computers, next), result: next }
    })
}

export function recordSeen(id: string, at: string): Promise<void> {
    return updateComputers(computers => ({ computers: computers.map(computer => (computer.id === id ? { ...computer, lastSeenAt: at } : computer)), result: undefined }))
}

export function removeComputer(id: string): Promise<boolean> {
    return updateComputers(computers => ({ computers: computers.filter(computer => computer.id !== id), result: computers.some(computer => computer.id === id) }))
}

const withEntry = (list: string[], entry: string): string[] => (list.includes(entry) ? list : [...list, entry])

// An app kept for a coworker covers every window of it (RER-1540): the title the card sends is not
// kept, and it replaces whatever that coworker kept of the same app before, one window kept before
// included, so a single row of the settings takes it back. The ones whose time ran out go.
function withScreenGrant(grants: RemoteScreenGrant[], grant: Omit<RemoteScreenGrant, 'id' | 'grantedAt'>, now: Date): RemoteScreenGrant[] {
    const others = activeScreenGrants(grants, now).filter(kept => !(kept.agentId === grant.agentId && kept.app === grant.app))
    return [...others, { ...grant, title: '', id: newId(), grantedAt: now.toISOString() }].slice(-SCREEN_GRANTS_MAX)
}

// The same launch said yes to again replaces the one kept before, under the server's latest name.
function withMcpLaunch(launches: RemoteMcpLaunchGrant[], launch: McpLaunch, now: Date): RemoteMcpLaunchGrant[] {
    const others = launches.filter(kept => !sameMcpLaunch(kept, launch))
    return [...others, { ...launch, id: newId(), grantedAt: now.toISOString() }].slice(-MCP_LAUNCHES_MAX)
}

type KeptBySettings = 'screenGrants' | 'mcpLaunches'

// One kept window or MCP launch taken off, by its id: a list sent back whole would undo a removal or
// one kept meanwhile. Null for a computer the box does not know.
function removeKept(list: KeptBySettings, id: string, keptId: string): Promise<StoredComputer | null> {
    return updateComputers(computers => {
        const current = computers.find(computer => computer.id === id)
        if (!current) return { computers, result: null }
        const settings = list === 'screenGrants' ? { ...current.settings, screenGrants: current.settings.screenGrants.filter(grant => grant.id !== keptId) } : { ...current.settings, mcpLaunches: current.settings.mcpLaunches.filter(launch => launch.id !== keptId) }
        const next = { ...current, settings }
        return { computers: replaceOrAppend(computers, next), result: next }
    })
}

export const removeScreenGrant = (id: string, grantId: string) => removeKept('screenGrants', id, grantId)
export const removeMcpLaunch = (id: string, launchId: string) => removeKept('mcpLaunches', id, launchId)

// An "always allow" answered on a card, a window kept for longer, or the launch of an MCP server. Null for a computer the box does not know.
export function addComputerRule(id: string, rule: RemoteComputerRule): Promise<StoredComputer | null> {
    return updateComputers(computers => {
        const current = computers.find(computer => computer.id === id)
        if (!current) return { computers, result: null }
        const settings = { ...current.settings }
        if (rule.kind === 'program') settings.allowedPrograms = withEntry(settings.allowedPrograms, rule.program)
        if (rule.kind === 'folder') settings.allowedFolders = withEntry(settings.allowedFolders, rule.folder)
        if (rule.kind === 'screen') settings.screenAlways = true
        if (rule.kind === 'window') settings.screenGrants = withScreenGrant(settings.screenGrants, { agentId: rule.agentId, agentName: rule.agentName, app: rule.app, title: rule.title, until: rule.until }, new Date())
        if (rule.kind === 'mcp') settings.mcpLaunches = withMcpLaunch(settings.mcpLaunches, { server: rule.server, executable: rule.executable, args: rule.args, env: rule.env }, new Date())
        const next = { ...current, settings: settingsOrDefaults.parse(settings) }
        return { computers: replaceOrAppend(computers, next), result: next }
    })
}
