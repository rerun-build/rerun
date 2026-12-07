import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import matter from 'gray-matter'
import { z } from 'zod'
import { logger } from '../../lib/logger.js'
import { listAgentIdsOnDisk, newId, nowIso, parseEnvFile, readEnvFile, serializeEnv, writeEnvFile, writeFileAtomic } from './files.js'
import type { StepIo } from './io.js'
import { agentEnvPath, configPath, isPathSegment, mcpTokenPath, skillDir, vaultDir, vaultItemDir, vaultItemEnvPath, vaultItemPath, vaultTokenPath, vaultTokensDir, workspaceDir } from './layout.js'
import { MCP_SERVER_NAME_RE, agentConfigSchema, createVaultItemSchema, vaultItemConfigSchema, type CreateVaultItemInput, type McpServer, type VaultItemConfig } from './schemas.js'

// Frozen: data-dir step 6, see `steps/io.ts`. Every catalog app a coworker installed in its own
// folder becomes an item of the Vault attached to it, its keys and tokens copied, and nothing is
// taken out of the coworker's folder. Two coworkers share an item only when that is certain: the
// same app keyed with the same values and the same servers, never an account signed in through
// OAuth. A paid app and a Composio account stay in the coworker's folder.

type VaultItem = { id: string; config: VaultItemConfig; env: Record<string, string> }

const registryEntrySchema = z
    .object({
        status: z.enum(['active', 'needs_config', 'needs_auth']).catch('active'),
        config: z.record(z.string(), z.string()).catch({}),
        authMethodId: z.string().optional(),
        mcpServers: z.array(z.string()).catch([]),
        envKeys: z.array(z.string()).catch([]),
        skills: z.array(z.string()).catch([]),
        oauth: z.object({ serverName: z.string(), url: z.string() }).optional().catch(undefined),
        managed: z.object({ provider: z.string(), serverName: z.string(), accountEmail: z.string().optional() }).optional().catch(undefined),
        composio: z.object({ toolkit: z.string() }).passthrough().optional().catch(undefined),
        app: z.object({ appSlug: z.string() }).passthrough().optional().catch(undefined),
        instanceId: z.string().optional(),
        label: z.string().optional(),
        installedAt: z.string().optional(),
    })
    .passthrough()
type RegistryEntry = z.infer<typeof registryEntrySchema>

const adoptedSchema = z.object({
    agents: z.record(z.string(), z.record(z.string(), z.object({ itemId: z.string(), installedAt: z.string().nullable() }))).default({}),
})
type Adopted = z.infer<typeof adoptedSchema>

const adoptedPath = (root: string) => resolve(vaultDir(root), 'adopted.json')

function readAdopted(root: string): Adopted {
    try {
        return adoptedSchema.parse(JSON.parse(readFileSync(adoptedPath(root), 'utf8')))
    } catch {
        return { agents: {} }
    }
}

function parseServiceRegistryKey(key: string): { slug: string; instanceId?: string } {
    const at = key.lastIndexOf('@')
    if (at <= 0) return { slug: key }
    const instanceId = key.slice(at + 1)
    if (!/^[a-z0-9]{6}$/.test(instanceId)) return { slug: key }
    return { slug: key.slice(0, at), instanceId }
}

async function readOwnRegistryEntries(root: string, agentId: string): Promise<Record<string, RegistryEntry>> {
    const path = resolve(workspaceDir(root, agentId), '.rerun/services.json')
    if (!existsSync(path)) return {}
    try {
        const raw = JSON.parse(await readFile(path, 'utf8')) as { services?: Record<string, unknown> }
        const entries: Record<string, RegistryEntry> = {}
        for (const [key, value] of Object.entries(raw.services ?? {})) {
            const parsed = registryEntrySchema.safeParse(value)
            if (parsed.success) entries[key] = parsed.data
        }
        return entries
    } catch {
        return {}
    }
}

const strictYaml = (matter as unknown as { engines: { yaml: { parse: (str: string, options?: unknown) => object } } }).engines.yaml.parse

function unquote(value: string): string {
    const trimmed = value.trim()
    if (trimmed.length < 2) return trimmed
    const quote = trimmed[0]!
    if ((quote === '"' || quote === "'") && trimmed.endsWith(quote)) return trimmed.slice(1, -1)
    return trimmed
}

function parseFlatFrontmatter(block: string): Record<string, string> {
    const data: Record<string, string> = {}
    let key: string | null = null
    for (const line of block.split('\n')) {
        if (!line.trim() || line.trimStart().startsWith('#')) {
            key = null
            continue
        }
        const match = /^([\w.-]+):[ \t]*(.*)$/.exec(line)
        if (match) {
            key = match[1]!
            data[key] = unquote(match[2]!)
            continue
        }
        if (key) data[key] = `${data[key]} ${line.trim()}`.trim()
    }
    return data
}

function tolerantYaml(block: string, options?: unknown): object {
    try {
        return strictYaml(block, options)
    } catch {
        return parseFlatFrontmatter(block)
    }
}

const MAX_SKILL_FILES = 200
const IGNORED_ENTRIES = new Set(['node_modules', '.git', '.DS_Store'])

async function walkSkillFiles(dir: string, prefix: string, out: string[]): Promise<void> {
    if (out.length >= MAX_SKILL_FILES) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (out.length >= MAX_SKILL_FILES) return
        if (IGNORED_ENTRIES.has(entry.name)) continue
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name
        if (entry.isDirectory()) await walkSkillFiles(join(dir, entry.name), rel, out)
        else if (entry.isFile() && rel !== 'SKILL.md') out.push(rel)
    }
}

// A skill whose folder cannot be walked was left out, like one whose SKILL.md cannot be read.
async function readSkill(root: string, agentId: string, slug: string): Promise<{ name: string; description: string; body: string }> {
    const dir = skillDir(root, agentId, slug)
    const parsed = matter(await readFile(resolve(dir, 'SKILL.md'), 'utf8'), { engines: { yaml: tolerantYaml } })
    const data = parsed.data as Record<string, unknown>
    const skill = { name: typeof data.name === 'string' ? data.name : slug, description: typeof data.description === 'string' ? data.description : '', body: parsed.content.trim() }
    await walkSkillFiles(dir, '', [])
    return skill
}

async function readAgentConfig(root: string, id: string) {
    return agentConfigSchema.parse(JSON.parse(await readFile(configPath(root, id), 'utf8')))
}

async function loadItem(io: StepIo, id: string): Promise<VaultItem> {
    const config = vaultItemConfigSchema.parse(JSON.parse(await readFile(vaultItemPath(io.dataDir, id), 'utf8')))
    const env = parseEnvFile((await io.readSecretFile(vaultItemEnvPath(io.dataDir, id))) ?? '')
    return { id, config, env }
}

const vaultItemExists = (root: string, id: string) => isPathSegment(id) && existsSync(vaultItemPath(root, id))

// An item that cannot be read is left out, unless it is sealed with no key to open it: then the
// whole Vault is closed.
async function listVaultItems(io: StepIo): Promise<VaultItem[]> {
    io.assertSecretsOpen()
    const root = vaultDir(io.dataDir)
    const names = existsSync(root) ? (await readdir(root, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name) : []
    const items: VaultItem[] = []
    for (const name of names) {
        if (!vaultItemExists(io.dataDir, name)) continue
        try {
            items.push(await loadItem(io, name))
        } catch (err) {
            if (io.isSealedSecretError(err)) throw err
            logger.warn({ item: name, err }, 'vault item left unread')
        }
    }
    return items.sort((a, b) => a.config.createdAt.localeCompare(b.config.createdAt) || a.id.localeCompare(b.id))
}

type ConflictKind = 'env' | 'server' | 'skill'
type Conflict = { agentId: string; itemId: string; kind: ConflictKind; name: string }
type Footprint = Pick<VaultItem, 'id' | 'config' | 'env'>

function sharedAgents(a: Footprint, b: Footprint, allAgents: string[]): string[] {
    if (a.config.sharedWithAll && b.config.sharedWithAll) return ['*']
    if (a.config.sharedWithAll) return b.config.agentIds.filter(id => allAgents.includes(id))
    if (b.config.sharedWithAll) return a.config.agentIds.filter(id => allAgents.includes(id))
    return a.config.agentIds.filter(id => b.config.agentIds.includes(id))
}

function findVaultConflicts(candidate: Footprint, others: Footprint[], allAgents: string[]): Conflict[] {
    const envKeys = new Set(Object.keys(candidate.env))
    const servers = new Set(candidate.config.mcpServers.map(server => server.name))
    const skills = new Set(candidate.config.skills.map(skill => skill.slug))
    if (envKeys.size === 0 && servers.size === 0 && skills.size === 0) return []
    const conflicts: Conflict[] = []
    for (const other of others) {
        const shared = sharedAgents(candidate, other, allAgents)
        if (shared.length === 0) continue
        const clashes: Array<[ConflictKind, string]> = [
            ...Object.keys(other.env)
                .filter(key => envKeys.has(key))
                .map(name => ['env', name] as [ConflictKind, string]),
            ...other.config.mcpServers
                .map(server => server.name)
                .filter(name => servers.has(name))
                .map(name => ['server', name] as [ConflictKind, string]),
            ...other.config.skills
                .filter(skill => skills.has(skill.slug) && (other.config.slug === null || other.config.slug !== candidate.config.slug))
                .map(skill => ['skill', skill.slug] as [ConflictKind, string]),
        ]
        for (const agentId of shared) for (const [kind, name] of clashes) conflicts.push({ agentId, itemId: other.id, kind, name })
    }
    return conflicts
}

async function assertNoConflicts(io: StepIo, candidate: Footprint): Promise<void> {
    const others = (await listVaultItems(io)).filter(item => item.id !== candidate.id)
    const [first] = findVaultConflicts(candidate, others, await listAgentIdsOnDisk(io.dataDir))
    if (!first) return
    const what = first.kind === 'env' ? `the variable ${first.name}` : first.kind === 'server' ? `an MCP server named "${first.name}"` : `a skill named "${first.name}"`
    throw new Error(`This coworker already gets ${what} from another item of the Vault`)
}

function assertServers(config: Pick<VaultItemConfig, 'mcpServers' | 'skills'>): void {
    for (const server of config.mcpServers) {
        if ([...Object.values(server.headers), ...Object.values(server.env)].includes('•••')) throw new Error('A server cannot be written back with a value the Vault redacted')
        if (server.name === 'rerun') throw new Error(`"rerun" is reserved for Rerun's own tools`)
        if (!MCP_SERVER_NAME_RE.test(server.name)) throw new Error(`Invalid MCP server name: ${JSON.stringify(server.name)}`)
    }
    const slugs = config.skills.map(skill => skill.slug)
    if (new Set(slugs).size !== slugs.length) throw new Error('Two skills of one item cannot share a slug')
}

function assertShareable(config: Pick<VaultItemConfig, 'app' | 'sharedWithAll'>): void {
    if (config.sharedWithAll && config.app) throw new Error('A paid app is attached coworker by coworker, never to everyone')
}

function assertAgentsExist(root: string, agentIds: string[]): void {
    const missing = agentIds.filter(id => !isPathSegment(id) || !existsSync(configPath(root, id)))
    if (missing.length > 0) throw new Error(`agent ${missing.join(', ')} not found`)
}

async function writeItemConfig(root: string, id: string, config: VaultItemConfig): Promise<void> {
    await writeFileAtomic(vaultItemPath(root, id), `${JSON.stringify(config, null, 4)}\n`, 0o600)
}

// The secrets first and `item.json` last: a folder without it is never listed.
async function createVaultItem(io: StepIo, input: CreateVaultItemInput): Promise<string> {
    const id = newId()
    const { env, ...fields } = createVaultItemSchema.parse(input)
    const now = nowIso()
    const config = vaultItemConfigSchema.parse({ ...fields, agentIds: [...new Set(fields.agentIds)], createdAt: now, updatedAt: now })
    assertServers(config)
    assertShareable(config)
    serializeEnv(env)
    if (vaultItemExists(io.dataDir, id)) throw new Error(`A vault item ${id} already exists`)
    assertAgentsExist(io.dataDir, config.agentIds)
    await assertNoConflicts(io, { id, config, env })
    await mkdir(vaultItemDir(io.dataDir, id), { recursive: true, mode: 0o700 })
    await writeEnvFile(vaultItemEnvPath(io.dataDir, id), env)
    await writeItemConfig(io.dataDir, id, config)
    return id
}

async function attachVaultItem(io: StepIo, id: string, agentId: string): Promise<string> {
    const current = await loadItem(io, id)
    assertAgentsExist(io.dataDir, [agentId])
    if (current.config.agentIds.includes(agentId)) return id
    const config = { ...current.config, agentIds: [...current.config.agentIds, agentId], updatedAt: nowIso() }
    await assertNoConflicts(io, { id, config, env: current.env })
    await writeItemConfig(io.dataDir, id, config)
    return id
}

async function clearLabel(io: StepIo, id: string): Promise<void> {
    const merged: Record<string, unknown> = { ...(await loadItem(io, id)).config }
    delete merged.label
    const config = vaultItemConfigSchema.parse({ ...merged, updatedAt: nowIso() })
    assertServers(config)
    assertShareable(config)
    await writeItemConfig(io.dataDir, id, config)
}

// Written back into every copy the item was adopted from that is still there: an engine from before
// the Vault, put back in place, then refreshes a live refresh token rather than a spent one.
async function saveVaultToken(io: StepIo, itemId: string, server: string, token: unknown): Promise<void> {
    if (!existsSync(vaultItemPath(io.dataDir, itemId))) return
    await mkdir(vaultTokensDir(io.dataDir, itemId), { recursive: true, mode: 0o700 })
    await writeFileAtomic(vaultTokenPath(io.dataDir, itemId, server), JSON.stringify(token, null, 4), 0o600)
    const adoptedFrom = Object.entries(readAdopted(io.dataDir).agents).flatMap(([agentId, keys]) => (Object.values(keys).some(record => record.itemId === itemId) ? [agentId] : []))
    for (const agentId of adoptedFrom) {
        const path = mcpTokenPath(io.dataDir, agentId, server)
        if (!existsSync(path)) continue
        await writeFileAtomic(path, JSON.stringify(token, null, 4), 0o600).catch(err => logger.warn({ agent: agentId, server, err }, 'vault adoption: token copy left stale'))
    }
}

// The compiler writes the coworker's own id into its servers (the hub identity headers); an item
// names whoever calls it instead.
function withoutAgentId(server: McpServer, agentId: string): McpServer {
    const swap = (value: string) => value.replaceAll(agentId, '${RERUN_AGENT_ID}')
    const swapRecord = (record: Record<string, string>) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, swap(value)]))
    return {
        ...server,
        ...(server.url === undefined ? {} : { url: swap(server.url) }),
        ...(server.command === undefined ? {} : { command: swap(server.command) }),
        args: server.args.map(swap),
        env: swapRecord(server.env),
        headers: swapRecord(server.headers),
    }
}

type Candidate = { input: CreateVaultItemInput; tokens: Record<string, unknown> }

async function candidateOf(io: StepIo, agentId: string, agentName: string, key: string, entry: RegistryEntry, servers: McpServer[], env: Record<string, string>): Promise<Candidate | null> {
    const { slug, instanceId } = parseServiceRegistryKey(key)
    const own = new Map(servers.map(server => [server.name, server]))
    const missing = entry.mcpServers.filter(name => !own.has(name))
    if (missing.length > 0) {
        logger.warn({ agent: agentId, key, missing }, 'vault adoption: connector left in the coworker folder, its servers are gone from its config')
        return null
    }
    const skills = []
    for (const skillSlug of entry.skills) {
        const skill = await readSkill(io.dataDir, agentId, skillSlug).catch(() => null)
        if (skill?.body) skills.push({ slug: skillSlug, name: skill.name, description: skill.description, body: skill.body })
    }
    const tokens: Record<string, unknown> = {}
    for (const server of entry.mcpServers) {
        try {
            const text = await io.readSecretFile(mcpTokenPath(io.dataDir, agentId, server))
            if (text !== null) tokens[server] = JSON.parse(text)
        } catch (err) {
            if (io.isSealedSecretError(err)) throw err
            // An unreadable token is a sign-in to make again, as it already was for the coworker.
        }
    }
    const input: CreateVaultItemInput = {
        kind: 'service',
        slug,
        name: slug,
        label: entry.label ?? agentName,
        status: entry.status,
        ...(entry.authMethodId ? { authMethodId: entry.authMethodId } : {}),
        config: entry.config,
        mcpServers: entry.mcpServers.map(name => withoutAgentId(own.get(name) as McpServer, agentId)),
        skills,
        ...(entry.oauth ? { oauth: entry.oauth } : {}),
        ...(entry.managed ? { managed: entry.managed } : {}),
        ...((instanceId ?? entry.instanceId) ? { instanceId: instanceId ?? entry.instanceId } : {}),
        env: Object.fromEntries(entry.envKeys.flatMap(name => (env[name] ? [[name, env[name]]] : []))),
        agentIds: [agentId],
        createdBy: null,
    }
    return { input, tokens }
}

// Only an app keyed with values, nothing signed in, can be told the same as another one for sure.
function mergeKey(input: Pick<CreateVaultItemInput, 'slug' | 'instanceId' | 'authMethodId' | 'config' | 'mcpServers' | 'env' | 'oauth' | 'managed'>): string | null {
    const env = input.env ?? {}
    if (input.oauth || input.managed || Object.keys(env).length === 0) return null
    const sorted = (record: Record<string, string> = {}) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
    return JSON.stringify([input.slug, input.instanceId ?? null, input.authMethodId ?? null, sorted(input.config), input.mcpServers ?? [], sorted(env)])
}

function itemMergeKey(item: VaultItem): string | null {
    if (item.config.kind !== 'service' || item.config.createdBy !== null || item.config.sharedWithAll) return null
    return mergeKey({ ...item.config, env: item.env, slug: item.config.slug ?? undefined })
}

function heldAlready(items: VaultItem[], agentId: string, key: string): boolean {
    const { slug, instanceId } = parseServiceRegistryKey(key)
    return items.some(item => item.config.kind === 'service' && item.config.slug === slug && (item.config.instanceId ?? undefined) === instanceId && (item.config.sharedWithAll || item.config.agentIds.includes(agentId)))
}

async function adoptAgent(io: StepIo, agentId: string, adopted: Adopted): Promise<number> {
    const config = await readAgentConfig(io.dataDir, agentId).catch(() => null)
    if (!config || config.kind === 'foreman' || config.ephemeral || agentId === 'foreman') return 0
    const entries = await readOwnRegistryEntries(io.dataDir, agentId)
    if (Object.keys(entries).length === 0) return 0
    const env = await readEnvFile(io, agentEnvPath(io.dataDir, agentId)).catch(err => {
        if (io.isSealedSecretError(err)) throw err
        return {} as Record<string, string>
    })
    const done = (adopted.agents[agentId] ??= {})
    let count = 0

    for (const [key, entry] of Object.entries(entries)) {
        if (entry.app || entry.composio) continue
        const previous = done[key]
        if (previous && previous.installedAt === (entry.installedAt ?? null)) continue
        const items = await listVaultItems(io)
        if (heldAlready(items, agentId, key)) continue
        const candidate = await candidateOf(io, agentId, config.displayName || config.name, key, entry, config.mcpServers, env)
        if (!candidate) continue
        try {
            const wanted = mergeKey(candidate.input)
            const twin = wanted ? items.find(item => itemMergeKey(item) === wanted) : undefined
            // A twin named after the first coworker it came from is no longer that coworker's alone.
            if (twin && twin.config.label !== candidate.input.label) await clearLabel(io, twin.id)
            const itemId = twin ? await attachVaultItem(io, twin.id, agentId) : await createVaultItem(io, candidate.input)
            for (const [server, token] of Object.entries(candidate.tokens)) await saveVaultToken(io, itemId, server, token)
            done[key] = { itemId, installedAt: entry.installedAt ?? null }
            count += 1
        } catch (err) {
            logger.warn({ agent: agentId, key, err }, 'vault adoption: connector left in the coworker folder')
        }
    }
    return count
}

// Re-runnable: what was adopted is skipped.
export async function vaultAdopt(io: StepIo): Promise<void> {
    await mkdir(vaultDir(io.dataDir), { recursive: true, mode: 0o700 })
    const adopted = readAdopted(io.dataDir)
    let count = 0
    for (const agentId of await listAgentIdsOnDisk(io.dataDir)) count += await adoptAgent(io, agentId, adopted)
    if (count === 0) return
    await writeFileAtomic(adoptedPath(io.dataDir), `${JSON.stringify(adopted, null, 4)}\n`, 0o600)
    logger.info({ count }, 'vault adoption: connectors moved to the Vault')
}
