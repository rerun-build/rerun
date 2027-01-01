import { Hono, type Context } from 'hono'
import { rm, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { Readable } from 'node:stream'
import { agentArchiveRequestSchema, bestEffort, createAgentSchema, duplicateAgentSchema, mcpTokenSchema, updateAgentKeysSchema, updateAgentMcpServersSchema, validTimeZone, type BoxDefaultModel, type ModelRoute } from '@rerun/contracts'
import { refuseBackupChain } from '../../connections/backups.js'
import { readBoxRoutes, readSpaceRoutes, refuseRoutes } from '../../connections/routes.js'
import { agentSpaceId } from '../../brain/boxes.js'
import { clearToken, saveToken } from '../../tools/mcp-auth.js'
import { probeMcpStatuses } from '../../tools/mcp-status.js'
import { agentMcpSpawn } from '../../tools/mcp-pool.js'
import { pruneCredentialFiles } from '../../tools/mcp-file-secrets.js'
import { createAgent } from '../../agents/factory.js'
import { agentConfigSchema, BRIDGE_SERVER_NAME, MCP_SERVER_NAME_RE } from '../../agents/types.js'
import { readAgentEnv, writeAgentEnv } from '../../agents/env.js'
import { markAgentDeleting, reloadAgent, unloadAgent } from '../../agents/registry.js'
import { agentExists, loadAgentFromDisk, loadAgentView, readAgentConfig } from '../../agents/loader.js'
import { withAgentLock } from '../../agents/lock.js'
import { buildArchive, planArchive } from '../../agents/archive.js'
import { importAgent } from '../../agents/import.js'
import { duplicateAgent } from '../../agents/duplicate.js'
import { activateAutomations } from '../../agents/automations.js'
import { replaceDisplayName, rewriteRenamedAgentReferences } from '../../agents/rename-references.js'
import { badRequest } from '../../lib/errors.js'
import { writeAgentConfig, mergeMcpServers, ReservedMcpServerNameError, InvalidMcpServerNameError } from '../../agents/config-write.js'
import { deleteAgentIndex, listAgentIndex, updateAgentIndex } from '../../db/repos/agents.js'
import { closeSystemDb } from '../../db/systemDb.js'
import { closeAgentDb } from '../../db/agentDb.js'
import { stopDesktop } from '../../desktop/session.js'
import { finishTakeover } from '../../desktop/takeover.js'
import { agentDir, agentMcpCredentialsDir, configPath, installPath, soulPath } from '../../config/paths.js'
import { agentToolCatalog } from '../../tools/catalog.js'
import { stopLeftCommandsOf } from '../../runtime/resources/background-commands.js'
import { abortAgentRuns, liveCallerOf } from '../../runtime/run-control.js'
import { stopScriptsWithoutLimit } from '../../runtime/scheduler.js'
import { stopLeftoversOf } from '../../schedules/script-run.js'
import { refreshBrand } from '../../brand/brand.js'
import type { RunModel } from '../../agents/availability.js'
import { servedRunModel } from '../../agents/backups.js'
import { forgetHealthAgent } from '../../health-data/store.js'
import { copyVaultAttachments, forgetVaultAgent } from '../../vault/store.js'
import { agentMcpServers } from '../../vault/runtime.js'
import { applyVaultChange } from '../../vault/apply.js'

export const agentRoutes = new Hono()

function publicView(id: string, config: unknown, soul: string, install: string, resolved: RunModel) {
    return { id, config, soul, install, resolvedConnectionId: resolved.connection?.id ?? null, resolvedProvider: resolved.provider, resolvedModel: resolved.model }
}

// `calledBy`, on a busy coworker only: the engine id of the coworker whose call it is answering. A hub
// that predates it asks for the run instead; an older engine leaves it out.
agentRoutes.get('/', async c => {
    const index = await listAgentIndex()
    return c.json({ agents: index.map(agent => (agent.status === 'busy' ? { ...agent, calledBy: liveCallerOf(agent.id) } : agent)) })
})

agentRoutes.post('/', async c => {
    const body = createAgentSchema.parse(await c.req.json())
    const agent = await createAgent({ config: body.config, soul: body.soul, install: body.install, keys: body.keys })
    // A new coworker gets what the Vault shares with everyone from its very first run.
    await applyVaultChange([agent.id])
    return c.json(publicView(agent.id, agent.config, agent.soul, agent.install, agent.resolved), 201)
})

const RENAME = /^([\p{L}\p{N}_-]{1,120}):([\p{L}\p{N}_-]{1,120})$/u

function parseRenames(values: string[]): Map<string, string> {
    return new Map(
        values.map(value => {
            const [, from, to] = RENAME.exec(value) ?? []
            if (!from || !to) throw badRequest('A `rename` reads `<old handle>:<new handle>`')
            return [from.toLowerCase(), to]
        }),
    )
}

// The body is the gzipped folder itself rather than a multipart field: an archive runs to
// 150 MB and `parseBody` would hold all of it in memory before anything is written.
agentRoutes.post('/import', async c => {
    const name = c.req.query('name')
    if (!name) throw badRequest('An import needs a `name` for the copy')
    const body = c.req.raw.body
    if (!body) throw badRequest('Expected a gzipped agent archive as the request body')
    const imported = await importAgent({
        body,
        name,
        displayName: c.req.query('displayName'),
        rerunTexts: c.req.query('rerunTexts') === '1',
        keepSchedulesOff: c.req.query('keepSchedulesOff') === '1',
        keepTriggersOff: c.req.query('keepTriggersOff') === '1',
        dropCommandServers: c.req.query('dropCommandServers') === '1',
        renames: parseRenames(c.req.queries('rename') ?? []),
    })
    await applyVaultChange([imported.id])
    return c.json(imported, 201)
})

// `servedConnectionId`: what its next run goes to, a backup while its own account is out or signed out.
agentRoutes.get('/:id', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const agent = await loadAgentView(id)
    const { served } = await servedRunModel(agent)
    return c.json({ ...publicView(id, agent.config, agent.soul, agent.install, agent.resolved), servedConnectionId: served.connection?.id ?? null })
})

agentRoutes.get('/:id/tools', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    await refreshBrand()
    return c.json({ families: agentToolCatalog(await readAgentConfig(id)) })
})

// The host's way of closing an installation the user skipped: `install_complete` is the agent's,
// and a skipped setup never reaches it.
agentRoutes.post('/:id/automations/activate', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    return c.json(await activateAutomations(await loadAgentFromDisk(id)))
})

// A copy on this same box, which is why it takes a JSON body and not a tarball: nothing leaves
// the engine, so nothing has to be packed, redacted or re-authorized on the way.
agentRoutes.post('/:id/duplicate', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const body = duplicateAgentSchema.parse(await c.req.json())
    const copy = await duplicateAgent(id, body)
    await copyVaultAttachments(id, copy.id)
    await applyVaultChange([copy.id])
    return c.json(copy, 201)
})

// A few exclusions travel in the address of a GET, a whole workspace of them in the body of a POST.
async function readExclusions(c: Context): Promise<string[]> {
    if (c.req.method === 'POST') return agentArchiveRequestSchema.parse(await c.req.json()).exclude
    return c.req.queries('exclude') ?? []
}

agentRoutes.on(['GET', 'POST'], '/:id/archive/plan', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    return c.json(await planArchive(id, await readExclusions(c)))
})

agentRoutes.on(['GET', 'POST'], '/:id/archive', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const { stream, bytes } = await buildArchive(id, await readExclusions(c))
    return new Response(Readable.toWeb(stream) as ReadableStream, {
        headers: {
            'Content-Type': 'application/gzip',
            'Content-Length': String(bytes),
            'Content-Disposition': `attachment; filename="${id}.tar.gz"`,
        },
    })
})

agentRoutes.patch('/:id', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const body = (await c.req.json()) as Record<string, unknown>
    if ('mcpServers' in body) return c.json({ error: 'mcpServers cannot be set here; use PATCH /agents/:id/mcp-servers with { upsert, remove }' }, 400)
    // `.partial()` makes every field optional but still materialises its `.default()`, so parsing
    // `{ verbosity }` hands back a full config where provider, model and description have silently
    // reverted. Keep only the fields the caller actually sent, or a PATCH would reset the rest.
    const validated = agentConfigSchema.partial().parse(body) as Record<string, unknown>
    const patch = Object.fromEntries(Object.entries(validated).filter(([field]) => field in body))
    if (typeof patch.timezone === 'string' && !validTimeZone(patch.timezone)) return c.json({ error: 'invalid timezone' }, 400)
    if (Array.isArray(patch.backups)) {
        const refused = await refuseBackupChain(patch.backups as BoxDefaultModel[])
        if (refused) return c.json({ error: refused.error }, refused.status)
    }
    if (Array.isArray(patch.routes)) {
        // A coworker's own list starts as a copy of its Box's or the workspace's: the picks of any go through as they are.
        const saved = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
        const spaceId = await agentSpaceId(id)
        const boxRoutes = spaceId ? ((await readSpaceRoutes())[spaceId] ?? []) : []
        const refused = await refuseRoutes(patch.routes as ModelRoute[], [...(saved.routes ?? []), ...boxRoutes, ...(await readBoxRoutes()).routes])
        if (refused) return c.json({ error: refused.error }, refused.status)
    }
    const agent = await withAgentLock(id, async () => {
        const current = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
        // An effort was picked for one model: a caller that moves the agent to another one without
        // naming an effort (the iPhone app, the box default) gets the new model's own default.
        const modelChanged = ('model' in patch && patch.model !== current.model) || ('connectionId' in patch && patch.connectionId !== current.connectionId)
        // Picking a model, the workspace default included, takes the coworker out of Smart routing: a
        // fixed model always wins over a route.
        const modelNamed = 'model' in patch || 'connectionId' in patch
        const next = agentConfigSchema.parse({
            ...current,
            ...(modelChanged && !('effort' in patch) ? { effort: null } : {}),
            ...(modelNamed && !('smartRouting' in patch) ? { smartRouting: false } : {}),
            ...patch,
            mcpServers: current.mcpServers,
            tools: { ...current.tools, ...(body.tools as object | undefined) },
            selfImprovement: { ...current.selfImprovement, ...(body.selfImprovement as object | undefined) },
            setup: { ...current.setup, ...(body.setup as object | undefined) },
            proactive: { ...current.proactive, ...(body.proactive as object | undefined) },
        })
        await writeAgentConfig(id, next)
        if (next.name !== current.name) {
            await updateAgentIndex(id, next.name)
        }
        if (typeof body.soul === 'string' && body.soul.trim().length > 0) {
            await writeFile(soulPath(id), `${body.soul.trim()}\n`, 'utf8')
        } else if (next.displayName && current.displayName?.trim() && next.displayName !== current.displayName && existsSync(soulPath(id))) {
            // The soul is written once, at creation, with the name the agent had then.
            const soul = await readFile(soulPath(id), 'utf8')
            const renamed = replaceDisplayName(soul, current.displayName.trim(), next.displayName)
            if (renamed !== soul) await writeFile(soulPath(id), renamed, 'utf8')
        }
        // Unlike the soul, an install prompt has to be erasable: answering "no setup needed"
        // means the file goes away, not that the previous instructions stay behind.
        if (typeof body.install === 'string') {
            const install = body.install.trim()
            if (install.length > 0) await writeFile(installPath(id), `${install}\n`, 'utf8')
            else await rm(installPath(id), { force: true })
        }
        return { renamedFrom: next.name !== current.name ? current.name : null, switchedOff: current.enabled && !next.enabled, loaded: await reloadAgent(id) }
    })
    if (agent.switchedOff) bestEffort(stopScriptsWithoutLimit(id), 'scripts of a coworker switched off not stopped', { agent: id })
    // Outside the lock: the rewrite takes every other agent's lock in turn, and two renames each
    // holding their own while waiting on the other's would never finish.
    if (agent.renamedFrom) await rewriteRenamedAgentReferences(id, agent.renamedFrom, agent.loaded.config.name)
    const view = agent.renamedFrom ? await reloadAgent(id) : agent.loaded
    return c.json(publicView(id, view.config, view.soul, view.install, view.resolved))
})

agentRoutes.patch('/:id/mcp-servers', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const { upsert, remove } = updateAgentMcpServersSchema.parse(await c.req.json())
    if (upsert?.some(server => server.name === BRIDGE_SERVER_NAME)) return c.json({ error: new ReservedMcpServerNameError().message }, 400)
    const invalid = upsert?.find(server => !MCP_SERVER_NAME_RE.test(server.name))
    if (invalid) return c.json({ error: new InvalidMcpServerNameError(invalid.name).message }, 400)
    const agent = await withAgentLock(id, async () => {
        const current = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
        current.mcpServers = mergeMcpServers(current.mcpServers, { upsert, remove })
        await writeAgentConfig(id, current)
        return reloadAgent(id)
    })
    return c.json(publicView(id, agent.config, agent.soul, agent.install, agent.resolved))
})

// Dials every server for real, so it is slow by nature: a caller asks for the names it needs.
agentRoutes.get('/:id/mcp-servers/status', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const names = c.req.queries('name')
    const [config, env] = await Promise.all([readAgentConfig(id), readAgentEnv(id)])
    const servers = agentMcpServers({ id, config }).filter(server => server.name !== BRIDGE_SERVER_NAME && (!names || names.includes(server.name)))
    return c.json({ servers: await probeMcpStatuses(id, servers, env, agentMcpSpawn({ id, env, config })) })
})

agentRoutes.put('/:id/mcp/:name/token', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const token = mcpTokenSchema.parse(await c.req.json())
    await saveToken(id, c.req.param('name'), { ...token, obtainedAt: token.obtainedAt ?? Date.now() })
    return c.json({ ok: true })
})

agentRoutes.delete('/:id/mcp/:name/token', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    await clearToken(id, c.req.param('name'))
    return c.json({ ok: true })
})

agentRoutes.get('/:id/keys', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const env = await readAgentEnv(id)
    const engineKeys = Object.keys(process.env)
        .filter(key => key.startsWith('RERUN_') && process.env[key])
        .sort()
    return c.json({ keys: Object.keys(env).sort(), engineKeys })
})

agentRoutes.patch('/:id/keys', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const { set, remove } = updateAgentKeysSchema.parse(await c.req.json())
    const keys = await withAgentLock(id, async () => {
        const next = await readAgentEnv(id)
        for (const key of remove) delete next[key]
        for (const [key, value] of Object.entries(set)) next[key] = value
        await writeAgentEnv(id, next)
        await pruneCredentialFiles(agentMcpCredentialsDir(id), next)
        await reloadAgent(id)
        return Object.keys(next).sort()
    })
    return c.json({ keys })
})

// Long enough for a run to write its last row before its database closes, short enough for the hub
// that waits on the answer.
const DELETE_RUNS_STOP_TIMEOUT_MS = 15_000

async function stopAgentRuns(id: string): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>(resolve => {
        timer = setTimeout(resolve, DELETE_RUNS_STOP_TIMEOUT_MS)
    })
    await Promise.race([abortAgentRuns(id), timeout]).finally(() => clearTimeout(timer))
}

agentRoutes.delete('/:id', async c => {
    const id = c.req.param('id')
    if (!agentExists(id)) return c.json({ error: 'agent not found' }, 404)
    const deleted = markAgentDeleting(id)
    try {
        // Before its databases close: a run left alive would reopen them and bring the folder back.
        await stopAgentRuns(id)
        await finishTakeover(id)
        await stopDesktop(id)
        await stopLeftCommandsOf(id)
        await stopLeftoversOf(id)
        unloadAgent(id)
        closeSystemDb(id)
        closeAgentDb(id)
        // Before the folder goes: an agent id can come back (an import names its copy), and the coworker
        // that gets it must never inherit the accounts of this one.
        await forgetVaultAgent(id)
        await forgetHealthAgent(id)
        await deleteAgentIndex(id)
        await rm(agentDir(id), { recursive: true, force: true })
        await rm(agentMcpCredentialsDir(id), { recursive: true, force: true })
    } finally {
        deleted()
    }
    return c.json({ deleted: id })
})
