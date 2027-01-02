import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-health-'))
process.env.RERUN_API_KEY = 'secret'

const { describe, expect, it, vi } = await import('vitest')
const { healthSchema, ENGINE_CAPABILITY_AGENT_BACKUPS, ENGINE_CAPABILITY_ARTIFACT_UPDATE, ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES, ENGINE_CAPABILITY_READ_ONLY, ENGINE_CAPABILITY_COWORKER_INTRO, ENGINE_CAPABILITY_BROWSER_FRESH_SESSION, ENGINE_CAPABILITY_APPROVER, ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS, ENGINE_CAPABILITY_SCHEDULE_WEEKS, ENGINE_CAPABILITY_DEEP_EFFORT, ENGINE_CAPABILITY_FILES_STREAM, ENGINE_CAPABILITY_FILES_ZIP, ENGINE_CAPABILITY_PUBLISHED_FILES, ENGINE_CAPABILITY_FOREMAN_COWORKER, ENGINE_CAPABILITY_FOREMAN_FILES, ENGINE_CAPABILITY_MCP_FILE_SECRETS, ENGINE_CAPABILITY_MESSAGE_EDIT, ENGINE_CAPABILITY_SCHEDULE_RENAME, ENGINE_CAPABILITY_SCRIPT_ROUTINES, ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT, ENGINE_CAPABILITY_SERVICE_TARGET, ENGINE_CAPABILITY_FOREMAN_TOOL_RULES, ENGINE_CAPABILITY_THREAD_NOTE, ENGINE_CAPABILITY_SIDE_QUESTION, ENGINE_CAPABILITY_HELD_TRIGGER, ENGINE_CAPABILITY_READ_ONLY_TRIGGER, ENGINE_CAPABILITY_TRIGGER_JWT, ENGINE_CAPABILITY_OPENCODE, ENGINE_CAPABILITY_REMOTE_COMPUTERS, ENGINE_CAPABILITY_VAULT_INSTANCE, ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT, ENGINE_CAPABILITY_VAULT_KEEP_SCHEME, ENGINE_CAPABILITY_VAULT_API, ENGINE_CAPABILITY_VAULT_RENAME } = await import('@rerun/contracts')
const { createServer } = await import('../server.js')
const { claimSession, registerRunAbort, releaseSession, unregisterRunAbort } = await import('../../runtime/run-control.js')
const { buildCommit, processStartedAt } = await import('../../runtime/build-info.js')
const { DATA_DIR_VERSION } = await import('../../datadir/migrations.js')
const { writeLastUpdate } = await import('../../runtime/last-update.js')

const app = createServer()

type Health = { status: string; activeAgents: number; activeRuns: number; claimedSessions: number; capabilities: string[]; commit: string | null; startedAt: string; layout: string; lastUpdate: unknown }

async function health(): Promise<Health> {
    const res = await app.request('/health')
    expect(res.status).toBe(200)
    return (await res.json()) as Health
}

describe('GET /health', () => {
    it('answers without the API key', async () => {
        expect((await app.request('/health')).status).toBe(200)
    })

    it('answers the contract the hub parses, with no field the contract does not name', async () => {
        const body = await (await app.request('/health')).json()
        expect(healthSchema.strict().safeParse(body).error).toBeUndefined()
    })

    it('says whether the credentials of the box are sealed, and never the key', async () => {
        const body = (await (await app.request('/health')).json()) as { secrets: unknown }
        expect(body.secrets).toEqual({ state: 'plain', sealedFiles: 0, callerMatches: null, reason: null })
    })

    it('reports its status, build and capabilities', async () => {
        const body = await health()
        expect(body).toMatchObject({ status: 'ok', activeAgents: 0, activeRuns: 0, claimedSessions: 0, commit: buildCommit(), startedAt: processStartedAt() })
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_FILES_STREAM)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_FILES_ZIP)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_PUBLISHED_FILES)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_FOREMAN_FILES)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_FOREMAN_COWORKER)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_SCRIPT_ROUTINES)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_SCHEDULE_WEEKS)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_SCHEDULE_RENAME)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_VAULT_RENAME)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_BROWSER_FRESH_SESSION)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_APPROVER)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_AGENT_BACKUPS)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_READ_ONLY)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_COWORKER_INTRO)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_VAULT_INSTANCE)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_VAULT_KEEP_SCHEME)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_VAULT_API)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_SIDE_QUESTION)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_HELD_TRIGGER)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_TRIGGER_JWT)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_READ_ONLY_TRIGGER)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_OPENCODE)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_ARTIFACT_UPDATE)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_MESSAGE_EDIT)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_MCP_FILE_SECRETS)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_DEEP_EFFORT)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_SERVICE_TARGET)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_FOREMAN_TOOL_RULES)
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_THREAD_NOTE)
        expect(Number.isNaN(Date.parse(body.startedAt))).toBe(false)
    })

    it('offers linked computers unless they are switched off, and counts the ones connected', async () => {
        const body = (await health()) as Health & { remoteComputers: number }
        expect(body.capabilities).toContain(ENGINE_CAPABILITY_REMOTE_COMPUTERS)
        expect(body.remoteComputers).toBe(0)
        vi.resetModules()
        vi.stubEnv('RERUN_REMOTE_COMPUTERS', 'off')
        const { createServer: create } = await import('../server.js')
        expect(((await (await create().request('/health')).json()) as Health).capabilities).not.toContain(ENGINE_CAPABILITY_REMOTE_COMPUTERS)
        vi.unstubAllEnvs()
    })

    it('says how its code is laid out and what the last update did', async () => {
        expect(await health()).toMatchObject({ layout: 'monorepo', lastUpdate: null })
        const last = writeLastUpdate({ status: 'error', commit: 'abc1234', error: 'checksum mismatch' })
        expect(await health()).toMatchObject({ lastUpdate: last })
    })

    // Nothing migrated this data-dir, so it reads as one from before the ladder.
    it('reports where the data-dir is against where this build takes it', async () => {
        expect(await health()).toMatchObject({ dataVersion: 0, dataVersionTarget: DATA_DIR_VERSION })
    })

    it('follows the live runs and the claimed sessions', async () => {
        registerRunAbort('run-a', 'agent-1')
        registerRunAbort('run-b', 'agent-1')
        claimSession('sess-a', 'run-a')
        expect(await health()).toMatchObject({ activeRuns: 2, claimedSessions: 1 })

        unregisterRunAbort('run-a')
        expect(await health()).toMatchObject({ activeRuns: 1, claimedSessions: 0 })

        claimSession('sess-c', 'run-c')
        expect(await health()).toMatchObject({ activeRuns: 1, claimedSessions: 1 })

        releaseSession('run-c')
        unregisterRunAbort('run-b')
        expect(await health()).toMatchObject({ activeRuns: 0, claimedSessions: 0 })
    })

    it('counts the run of a script routine among the live runs', async () => {
        registerRunAbort('script-a', 'agent-1', { script: true })
        expect(await health()).toMatchObject({ activeRuns: 1 })
        unregisterRunAbort('script-a')
        expect(await health()).toMatchObject({ activeRuns: 0 })
    })
})
