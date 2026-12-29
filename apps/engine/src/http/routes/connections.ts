import { Hono } from 'hono'
import { z } from 'zod'
import { CONNECTION_TOKEN_KEY, RERUN_CONNECTION_ID, boxBackupsSchema, boxDefaultModelSchema, boxRoutesSchema, createConnectionSchema, spaceRoutesWriteSchema, customProbeInputSchema, openaiRegionProblem, retireModelsSchema, trimBaseUrl, updateConnectionKeysSchema, updateConnectionSchema } from '@rerun/contracts'
import { connectionExists, isConnected, toSummary } from '../../connections/loader.js'
import { findConnection, getConnection, listConnections } from '../../connections/registry.js'
import { assertConnectionDeletable, createConnection, deleteConnection, patchConnection, updateConnectionKeys } from '../../connections/store.js'
import { connectionUsage, releaseConnection } from '../../connections/release.js'
import { clearBoxDefault, readBoxDefault, writeBoxDefault } from '../../connections/default.js'
import { dropConnectionBackups, readBoxBackups, refuseBackupChain, writeBoxBackups } from '../../connections/backups.js'
import { readBoxRoutes, readSpaceRoutes, refuseRoutes, writeBoxRoutes, writeRoutesOfSpace } from '../../connections/routes.js'
import { servesModel } from '../../connections/resolve.js'
import { retireModels } from '../../connections/migrate.js'
import { defaultModelOf, repairBoxDefault } from '../../agents/availability.js'
import { refreshRerunCatalog, rerunCatalog } from '../../agents/rerun-upstream.js'
import { codexPlanLimits } from '../../connections/codex-plan-limits.js'
import { refreshOpencodeCatalog, refreshStaleOpencodeCatalog } from '../../connections/opencode-catalog.js'
import { opencodePlanLimits } from '../../connections/opencode-plan-limits.js'
import { grokPlanLimits } from '../../connections/grok-plan-limits.js'
import { refreshGrokModels, refreshStaleGrokModels } from '../../connections/grok-models.js'
import { refreshAgyModels, refreshStaleAgyModels } from '../../connections/agy-models.js'
import { antigravityPlanLimits } from '../../connections/agy-plan-limits.js'
import { refreshKimiModels, refreshStaleKimiModels } from '../../connections/kimi-models.js'
import { kimiPlanLimits } from '../../connections/kimi-plan-limits.js'
import { awaitPendingPlanLimits, refreshStalePlanLimits } from '../../connections/plan-limit-readers.js'
import { probeConnectionBaseUrl, probeCustomEndpoint, refreshCustomCatalog, refreshStaleCustomCatalogs } from '../../connections/custom-catalog.js'
import { withProbedAzureDeployments, withProbedAzurePatch } from '../../connections/azure-deployments.js'
import type { LoadedConnection } from '../../connections/types.js'
import { AgySignInError, cancelAgySignIn, finishAgySignIn, startAgySignIn } from '../../connections/agy-sign-in.js'
import { AgyUnavailableError } from '../../runtime/agy-cli.js'
import { KimiSignInError, cancelKimiSignIn, pollKimiSignIn, startKimiSignIn } from '../../connections/kimi-sign-in.js'
import { KimiUnavailableError } from '../../runtime/kimi-cli.js'
import { MicrosoftSignInError, cancelMicrosoftSignIn, microsoftSignInStatus, startMicrosoftSignIn } from '../../connections/microsoft-sign-in.js'
import { sendNotification } from '../../runtime/notify.js'
import { logger } from '../../lib/logger.js'

export const connectionRoutes = new Hono()

// Tells the hub the box now runs on the workspace's own AI, which ticks its getting-started step.
// Fire and forget: an unreachable hub never fails the write that just succeeded.
function announceConnected(connection: LoadedConnection): void {
    if (connection.id === RERUN_CONNECTION_ID || !isConnected(connection)) return
    void sendNotification({ event: 'box.connection.connected', kind: 'info', agentId: null, message: connection.config.provider })
}

connectionRoutes.get('/', async c => {
    const connections = await listConnections()
    // Off the reading already held, so the star the list returns is one the subscription serves. A
    // repair that fails (two lists writing the star at once) leaves the stored one for the next list.
    for (const connection of connections) {
        await repairBoxDefault(connection).catch(err => logger.warn({ err, connection: connection.id }, 'box default repair failed'))
    }
    // `fresh` is the AI providers panel opening: it waits (capped) for the readings it starts, so the
    // usage it shows is today's. A model picker never asks for it, and only waits on a run's read.
    const fresh = c.req.query('fresh') === '1'
    if (!fresh) await awaitPendingPlanLimits(connections)
    refreshStalePlanLimits(connections)
    if (fresh) await awaitPendingPlanLimits(connections)
    if (connections.some(connection => connection.config.provider === 'opencode')) refreshStaleOpencodeCatalog()
    refreshStaleCustomCatalogs(connections)
    refreshStaleGrokModels(connections)
    refreshStaleAgyModels(connections)
    refreshStaleKimiModels(connections)
    // A picker lists the models of the organization's catalogue too: read them, within the hub's 2 s.
    if (connections.some(connection => connection.id === RERUN_CONNECTION_ID)) await rerunCatalog()
    return c.json({ connections: connections.map(toSummary), default: await readBoxDefault(), backups: await readBoxBackups(), routes: await readBoxRoutes(), spaceRoutes: await readSpaceRoutes() })
})

// Registered before `/:id`: Hono matches same-method routes in registration order, so `/default`
// would otherwise be read as a connection id.
connectionRoutes.put('/default', async c => {
    const { connectionId, model } = boxDefaultModelSchema.parse(await c.req.json())
    const connection = await findConnection(connectionId)
    if (!connection) return c.json({ error: 'connection not found' }, 404)
    if (!servesModel(connection, model) && connection.id === RERUN_CONNECTION_ID) await refreshRerunCatalog()
    if (!servesModel(connection, model)) return c.json({ error: `This connection does not offer ${model}` }, 400)
    return c.json(await writeBoxDefault({ connectionId, model }))
})

connectionRoutes.delete('/default', async c => {
    await clearBoxDefault()
    return c.json({ default: null })
})

// The whole list at once: the order is the setting, so a reorder is a write of the list.
connectionRoutes.put('/backups', async c => {
    const next = boxBackupsSchema.parse(await c.req.json())
    const refused = await refuseBackupChain(next.backups)
    if (refused) return c.json({ error: refused.error }, refused.status)
    return c.json(await writeBoxBackups(next))
})

// The switch and the whole list at once, like the backups.
connectionRoutes.put('/routes', async c => {
    const next = boxRoutesSchema.parse(await c.req.json())
    const refused = await refuseRoutes(next.routes, (await readBoxRoutes()).routes)
    if (refused) return c.json({ error: refused.error }, refused.status)
    return c.json(await writeBoxRoutes(next))
})

// The whole list of one Box, null to send it back to the workspace's. Its list starts as a copy of the
// workspace's: the picks of either go through as they are.
connectionRoutes.put('/space-routes/:spaceId', async c => {
    const { routes } = spaceRoutesWriteSchema.parse(await c.req.json())
    const spaceId = c.req.param('spaceId')
    if (routes) {
        const refused = await refuseRoutes(routes, [...((await readSpaceRoutes())[spaceId] ?? []), ...(await readBoxRoutes()).routes])
        if (refused) return c.json({ error: refused.error }, refused.status)
    }
    return c.json({ spaceRoutes: await writeRoutesOfSpace(spaceId, routes) })
})

// Models their provider stopped serving, moved to their successors everywhere the box names them: the
// hub's daily sweep sends them (RER-1465), so a retirement needs no engine release.
connectionRoutes.post('/retired-models', async c => {
    const { retirements } = retireModelsSchema.parse(await c.req.json())
    return c.json(await retireModels(retirements))
})

// A Google AI plan signs in on the box itself: Antigravity's CLI prints the Google link and only that
// process can redeem the code Google shows (PKCE). The tokens never leave the box.
const AGY_SIGN_IN_STATUS: Record<AgySignInError['code'], 400 | 409 | 410 | 429> = { expired: 410, code_refused: 400, account_already_connected: 409, not_antigravity: 400, busy: 429 }

function agySignInFailure(error: unknown): { body: { error: string; code: string }; status: 400 | 409 | 410 | 429 | 503 } | null {
    if (error instanceof AgySignInError) return { body: { error: error.message, code: error.code }, status: AGY_SIGN_IN_STATUS[error.code] }
    if (error instanceof AgyUnavailableError) return { body: { error: error.message, code: 'runtime_unavailable' }, status: 503 }
    return null
}

const agyCodeSchema = z.object({ code: z.string().min(1), connectionId: z.string().optional(), name: z.string().trim().min(1).optional() })

connectionRoutes.post('/antigravity/sign-in', async c => {
    try {
        return c.json(await startAgySignIn(), 201)
    } catch (error) {
        const failure = agySignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        logger.warn({ err: error }, 'antigravity sign-in did not start')
        return c.json({ error: error instanceof Error ? error.message : 'The Google sign-in did not start', code: 'runtime_unavailable' }, 503)
    }
})

connectionRoutes.post('/antigravity/sign-in/:signInId/code', async c => {
    const input = agyCodeSchema.parse(await c.req.json())
    try {
        const connection = await finishAgySignIn(c.req.param('signInId'), input)
        await readCliModelsBeforeAdopting(connection)
        await adoptBoxDefault(connection)
        announceConnected(connection)
        return c.json(toSummary(connection), input.connectionId ? 200 : 201)
    } catch (error) {
        const failure = agySignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        throw error
    }
})

connectionRoutes.delete('/antigravity/sign-in/:signInId', async c => {
    await cancelAgySignIn(c.req.param('signInId'))
    return c.body(null, 204)
})

// A Kimi Code plan signs in on the box too, with a device code: `kimi login` prints Kimi's link and
// code, then waits for the person to approve it on kimi.ai. The tokens never leave the box.
const KIMI_SIGN_IN_STATUS: Record<KimiSignInError['code'], 400 | 409 | 410 | 429> = { expired: 410, account_already_connected: 409, not_kimi: 400, busy: 429 }

function kimiSignInFailure(error: unknown): { body: { error: string; code: string }; status: 400 | 409 | 410 | 429 | 503 } | null {
    if (error instanceof KimiSignInError) return { body: { error: error.message, code: error.code }, status: KIMI_SIGN_IN_STATUS[error.code] }
    if (error instanceof KimiUnavailableError) return { body: { error: error.message, code: 'runtime_unavailable' }, status: 503 }
    return null
}

const kimiPollSchema = z.object({ connectionId: z.string().optional(), name: z.string().trim().min(1).optional() })

connectionRoutes.post('/kimi/sign-in', async c => {
    try {
        return c.json(await startKimiSignIn(), 201)
    } catch (error) {
        const failure = kimiSignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        logger.warn({ err: error }, 'kimi sign-in did not start')
        return c.json({ error: error instanceof Error ? error.message : 'The Kimi sign-in did not start', code: 'runtime_unavailable' }, 503)
    }
})

// Pending until the person approves the code on kimi.ai; the poll that finds the CLI done stores the connection.
connectionRoutes.post('/kimi/sign-in/:signInId/poll', async c => {
    const input = kimiPollSchema.parse(await c.req.json().catch(() => ({})))
    try {
        const answer = await pollKimiSignIn(c.req.param('signInId'), input)
        if (answer.status === 'pending') return c.json({ status: 'pending' })
        if (answer.justConnected) {
            await readCliModelsBeforeAdopting(answer.connection)
            await adoptBoxDefault(answer.connection)
            announceConnected(answer.connection)
        }
        return c.json({ status: 'connected', connectionId: answer.connection.id, connection: toSummary(answer.connection) })
    } catch (error) {
        const failure = kimiSignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        throw error
    }
})

connectionRoutes.delete('/kimi/sign-in/:signInId', async c => {
    await cancelKimiSignIn(c.req.param('signInId'))
    return c.body(null, 204)
})

const MICROSOFT_SIGN_IN_STATUS: Record<MicrosoftSignInError['code'], 400 | 409 | 410 | 429> = { expired: 410, code_refused: 400, code_blocked: 400, declined: 400, account_already_connected: 409, not_microsoft: 400, busy: 429 }

function microsoftSignInFailure(error: unknown): { body: { error: string; code: string }; status: 400 | 409 | 410 | 429 } | null {
    return error instanceof MicrosoftSignInError ? { body: { error: error.message, code: error.code }, status: MICROSOFT_SIGN_IN_STATUS[error.code] } : null
}

const microsoftStartSchema = z.object({ connectionId: z.string().optional(), name: z.string().trim().min(1).optional() })

// The box polls Microsoft and makes the connection on its own: the first read that sees it connected
// adopts the default and announces it, once.
const announcedMicrosoftSignIns = new Set<string>()

async function welcomed(connection: LoadedConnection): Promise<void> {
    await adoptBoxDefault(connection)
    announceConnected(connection)
}

connectionRoutes.post('/microsoft/sign-in', async c => {
    try {
        return c.json(await startMicrosoftSignIn(microsoftStartSchema.parse(await c.req.json().catch(() => ({})))), 201)
    } catch (error) {
        const failure = microsoftSignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        logger.warn({ err: error }, 'microsoft sign-in did not start')
        return c.json({ error: error instanceof Error ? error.message : 'The Microsoft sign-in did not start', code: 'code_refused' }, 503)
    }
})

connectionRoutes.get('/microsoft/sign-in/:signInId', async c => {
    const signInId = c.req.param('signInId')
    try {
        const status = microsoftSignInStatus(signInId)
        if (status.state === 'connected' && status.connectionId && !announcedMicrosoftSignIns.has(signInId)) {
            announcedMicrosoftSignIns.add(signInId)
            await welcomed(await getConnection(status.connectionId))
        }
        return c.json(status)
    } catch (error) {
        const failure = microsoftSignInFailure(error)
        if (failure) return c.json(failure.body, failure.status)
        throw error
    }
})

connectionRoutes.delete('/microsoft/sign-in/:signInId', async c => {
    cancelMicrosoftSignIn(c.req.param('signInId'))
    return c.body(null, 204)
})

// Asked from the box rather than from the hub: on a self-hosted install the endpoint sits on the
// owner's machine or network, which only the engine can reach. The hub vets the address first.
connectionRoutes.post('/probe', async c => {
    const input = customProbeInputSchema.parse(await c.req.json())
    return c.json(await probeCustomEndpoint(input))
})

connectionRoutes.post('/', async c => {
    const body = await withProbedAzureDeployments(createConnectionSchema.parse(await c.req.json()))
    const connection = await createConnection(body)
    await readCliModelsBeforeAdopting(connection)
    await adoptBoxDefault(connection)
    announceConnected(connection)
    return c.json(toSummary(connection), 201)
})

connectionRoutes.patch('/:id', async c => {
    const id = c.req.param('id')
    if (!connectionExists(id)) return c.json({ error: 'connection not found' }, 404)
    const current = await getConnection(id)
    const patch = await withProbedAzurePatch(current, updateConnectionSchema.parse(await c.req.json()))
    if (current.config.provider === 'custom' && patch.baseUrl && trimBaseUrl(patch.baseUrl) !== trimBaseUrl(current.config.baseUrl ?? '')) {
        const { probe, model, keyGiven, headersGiven } = await probeConnectionBaseUrl(current, patch.baseUrl)
        if (probe.problem) return c.json({ error: 'custom endpoint did not answer', probe, model, keyGiven, headersGiven }, 422)
        // The form that answered is the one kept (`https`, `/v1`).
        patch.baseUrl = probe.baseUrl
    }
    if (current.config.provider === 'openai' && patch.baseUrl && trimBaseUrl(patch.baseUrl) !== trimBaseUrl(current.config.baseUrl ?? '')) {
        const notRegional = await openaiRegionProblem(patch.baseUrl, current.env[CONNECTION_TOKEN_KEY.openai])
        if (notRegional) return c.json({ error: 'the key of this connection has no data residency at that host', notRegional }, 422)
    }
    const connection = await patchConnection(id, patch)
    if (patch.baseUrl !== undefined) await refreshCustomCatalog(connection)
    // Switching off the model the box default names would leave every agent that picked nothing
    // dropping to Rerun with nothing on screen saying so. This is the one write that can see it.
    const boxDefault = await readBoxDefault()
    if (boxDefault?.connectionId === id && !servesModel(connection, boxDefault.model)) await writeBoxDefault({ connectionId: id, model: defaultModelOf(connection) })
    return c.json(toSummary(connection))
})

connectionRoutes.patch('/:id/keys', async c => {
    const id = c.req.param('id')
    if (!connectionExists(id)) return c.json({ error: 'connection not found' }, 404)
    const body = updateConnectionKeysSchema.parse(await c.req.json())
    const keys = await updateConnectionKeys(id, body)
    const connection = await getConnection(id)
    await readCliModelsBeforeAdopting(connection)
    await adoptBoxDefault(connection)
    announceConnected(connection)
    return c.json({ keys })
})

// What a delete would move back onto the box default, so the UI can name it before it happens.
connectionRoutes.get('/:id/usage', async c => {
    const id = c.req.param('id')
    if (!connectionExists(id)) return c.json({ error: 'connection not found' }, 404)
    return c.json(await connectionUsage(id))
})

connectionRoutes.delete('/:id', async c => {
    const id = c.req.param('id')
    if (!connectionExists(id)) return c.json({ error: 'connection not found' }, 404)
    // Before the release, not after: detaching every agent and then refusing the delete would leave
    // the box worse off than a plain refusal.
    assertConnectionDeletable(id)
    const released = await releaseConnection(id)
    await deleteConnection(id)
    await dropConnectionBackups(id)
    return c.json({ deleted: id, released })
})

// The first default a box adopts must be a model the account's Codex serves, and the only reading
// that can say so is the one taken against the credential that just arrived. Awaited here, a few
// seconds at most, because the adoption below is the one write that cannot wait for the next list.
// OpenCode's live catalog says the same of a model it stopped publishing, Grok Build's list of the
// models the account is served, a Google AI plan its tier and models, and a Kimi Code plan its models. Nothing to read for the other providers:
// Claude refuses nothing, a key has no CLI.
async function readCliModelsBeforeAdopting(connection: LoadedConnection): Promise<void> {
    if (connection.config.provider === 'codex') await codexPlanLimits.refresh(connection)
    if (connection.config.provider === 'opencode') await Promise.all([refreshOpencodeCatalog(), opencodePlanLimits.refresh(connection)])
    if (connection.config.provider === 'custom') await refreshCustomCatalog(connection)
    if (connection.config.provider === 'grok') await Promise.all([refreshGrokModels(connection), grokPlanLimits.refresh(connection)])
    if (connection.config.provider === 'antigravity') await Promise.all([refreshAgyModels(connection), antigravityPlanLimits.refresh(connection)])
    if (connection.config.provider === 'kimi') await Promise.all([refreshKimiModels(connection), kimiPlanLimits.refresh(connection)])
}

// Plugging the first credential into a box is the whole setup, and on its own it changes nothing:
// with no default written, the resolution ladder keeps every agent on the keyless Rerun connection
// until someone finds the star in the connection detail. So the first one adopts the default.
//
// Only while nothing else is plugged in — moving the default onto a connection added next to a
// working one would move the bill without anyone asking.
async function adoptBoxDefault(connection: LoadedConnection): Promise<void> {
    if (connection.id === RERUN_CONNECTION_ID || !isConnected(connection)) return
    if (await readBoxDefault()) return
    const others = (await listConnections()).filter(c => c.id !== connection.id && c.id !== RERUN_CONNECTION_ID)
    if (others.some(isConnected)) return
    const model = defaultModelOf(connection)
    // `defaultModelOf` falls back to the provider default on a connection offering nothing, and a
    // pair no list serves would star a row the UI never shows.
    if (!servesModel(connection, model)) return
    await writeBoxDefault({ connectionId: connection.id, model })
}
