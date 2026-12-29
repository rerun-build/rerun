import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { Provider } from '@rerun/contracts'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cxmigrate-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { RERUN_CONNECTION_ID } = await import('@rerun/contracts')
const { agentDir, agentEnvPath, codexAuthPath, configPath, connectionConfigPath, connectionDir, connectionsDir, connectionsMigratedPath } = await import('../config/paths.js')
const { readEnvFile, writeEnvFile } = await import('../lib/env-file.js')
const { reconcileConnections, retireModels } = await import('./migrate.js')
const { clearBoxRoutes, clearSpaceRoutes, readBoxRoutes, readSpaceRoutes, writeBoxRoutes, writeRoutesOfSpace } = await import('./routes.js')
const { DATA_DIR_MIGRATIONS } = await import('../datadir/migrations.js')
const { listConnections, unloadConnection } = await import('./registry.js')
const { getAgent } = await import('../agents/registry.js')
const { toSummary, loadConnectionFromDisk } = await import('./loader.js')
const { readBoxDefault, writeBoxDefault } = await import('./default.js')
const { agentsDir } = await import('../config/paths.js')
const { clearBoxBackups, readBoxBackups, writeBoxBackups } = await import('./backups.js')
const { listSchedules, writeSchedule } = await import('../schedules/loader.js')
const { listTriggers, writeTrigger } = await import('../triggers/loader.js')

const CLAUDE_TOKEN = 'sk-ant-oat-shared-by-two-agents'

async function seedAgent(id: string, config: Record<string, unknown>, env: Record<string, string>) {
    await mkdir(agentDir(id), { recursive: true })
    await writeFile(configPath(id), JSON.stringify({ name: id, description: '', model: 'sonnet', tools: {}, mcpServers: [], selfImprovement: {}, ...config }, null, 4), 'utf8')
    await writeEnvFile(agentEnvPath(id), env)
}

async function readConfig(id: string): Promise<Record<string, unknown>> {
    return JSON.parse(await readFile(configPath(id), 'utf8')) as Record<string, unknown>
}

async function connections() {
    return (await listConnections()).filter(c => c.id !== RERUN_CONNECTION_ID).map(toSummary)
}

// The fold is step 1 of the data-dir ladder, frozen: what runs on a box is that step.
const baseline = DATA_DIR_MIGRATIONS.find(step => step.id === 'baseline')!

async function migrateConnections() {
    await baseline.up()
    await reconcileConnections()
}

beforeEach(async () => {
    for (const id of ['alpha', 'beta', 'gamma', RERUN_CONNECTION_ID]) unloadConnection(id)
    await rm(connectionsDir(), { recursive: true, force: true })
    await rm(agentsDir(), { recursive: true, force: true })
    await clearBoxBackups()
    await clearBoxRoutes()
    await clearSpaceRoutes()
})

describe('migrateConnections', () => {
    it('folds two agents sharing a subscription into one connection', async () => {
        await seedAgent('alpha', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN, CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'r1' })
        await seedAgent('beta', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN, CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'r1' })

        await migrateConnections()

        const created = await connections()
        expect(created).toHaveLength(1)
        expect(created[0].provider).toBe('claude')
        expect((await readConfig('alpha')).connectionId).toBe(created[0].id)
        expect((await readConfig('beta')).connectionId).toBe(created[0].id)
    })

    it('keeps two different credentials as two connections', async () => {
        await seedAgent('alpha', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: 'token-one' })
        await seedAgent('beta', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: 'token-two' })

        await migrateConnections()

        const created = await connections()
        expect(created).toHaveLength(2)
        expect((await readConfig('alpha')).connectionId).not.toBe((await readConfig('beta')).connectionId)
    })

    // The whole point of the migration: an agent's .env keeps everything that is not a provider
    // credential, because MCP servers, the shell tool and the connectors all read it.
    it('strips only the provider keys from the agent env', async () => {
        await seedAgent('alpha', { provider: 'anthropic' }, { ANTHROPIC_API_KEY: 'k', STRIPE_API_KEY: 'sk_test_x', MY_VAR: 'hello' })

        await migrateConnections()

        expect(await readEnvFile(agentEnvPath('alpha'))).toEqual({ STRIPE_API_KEY: 'sk_test_x', MY_VAR: 'hello' })
    })

    // The fold shipped before OpenCode existed: on a v0 data-dir, an OPENCODE_API_KEY in an agent's
    // .env can only be a variable of the user's shell, and it stays where it is.
    it('leaves a provider added after the fold alone', async () => {
        await seedAgent('alpha', { provider: 'opencode' }, { OPENCODE_API_KEY: 'oc_sk_shell', MY_VAR: 'hello' })

        await migrateConnections()

        expect(await connections()).toHaveLength(0)
        expect(await readEnvFile(agentEnvPath('alpha'))).toEqual({ OPENCODE_API_KEY: 'oc_sk_shell', MY_VAR: 'hello' })
        expect((await readConfig('alpha')).connectionId).toBeNull()
    })

    it('carries the OpenRouter overrides onto the connection', async () => {
        await seedAgent(
            'alpha',
            { provider: 'openrouter', openrouterBaseUrl: 'https://router.example.com/v1', openrouterModels: ['acme/router-large'] },
            { OPENROUTER_API_KEY: 'k' },
        )

        await migrateConnections()

        const [created] = await connections()
        expect(created.baseUrl).toBe('https://router.example.com/v1')
        expect(created.extraModels).toEqual(['acme/router-large'])
        const config = await readConfig('alpha')
        expect(config.openrouterBaseUrl).toBeUndefined()
        expect(config.openrouterModels).toBeUndefined()
    })

    it('moves the codex home under its connection', async () => {
        await seedAgent('alpha', { provider: 'codex' }, { CODEX_OAUTH_TOKEN: 't' })
        await mkdir(resolve(agentDir('alpha'), '.codex'), { recursive: true })
        await writeFile(resolve(agentDir('alpha'), '.codex', 'auth.json'), '{"tokens":{}}', 'utf8')

        await migrateConnections()

        const [created] = await connections()
        expect(await readFile(codexAuthPath(created.id), 'utf8')).toBe('{"tokens":{}}')
    })

    // An agent whose credential was never set has nothing to point at, and must not silently
    // inherit another agent's subscription.
    it('leaves an agent with no credential unattached', async () => {
        await seedAgent('alpha', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN })
        await seedAgent('gamma', { provider: 'anthropic' }, {})

        await migrateConnections()

        expect((await readConfig('gamma')).connectionId).toBeNull()
    })

    it('does nothing on a second run', async () => {
        await seedAgent('alpha', { provider: 'claude' }, { CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN })
        await migrateConnections()
        const first = await connections()

        await migrateConnections()

        expect(await connections()).toHaveLength(first.length)
        expect((await readConfig('alpha')).connectionId).toBe(first[0].id)
    })

    // Rerun Balanced used to be stored as the OpenRouter id it ran on. Left as it is, the
    // connections tab lists it next to the current id as a second row spelled "Balanced".
    it('renames the id Rerun Balanced was stored under, and the box default naming it', async () => {
        await mkdir(connectionDir(RERUN_CONNECTION_ID), { recursive: true })
        const legacy = { name: 'Rerun', provider: 'rerun', models: ['qwen/qwen3.7-max'], extraModels: [], createdAt: '2026-01-01T00:00:00.000Z' }
        await writeFile(connectionConfigPath(RERUN_CONNECTION_ID), JSON.stringify(legacy, null, 4), 'utf8')
        await writeBoxDefault({ connectionId: RERUN_CONNECTION_ID, model: 'qwen/qwen3.7-max' })

        await migrateConnections()

        expect((await loadConnectionFromDisk(RERUN_CONNECTION_ID)).config.models).toEqual(['rerun-max', 'rerun-fast', 'rerun-smart'])
        expect(await readBoxDefault()).toEqual({ connectionId: RERUN_CONNECTION_ID, model: 'rerun-max' })
    })

    // Google stopped serving Gemini 4 Argon to new keys and points them to Gemini 4 Carbon (RER-768).
    it('moves a Google connection and the box default off Gemini 4 Argon', async () => {
        await mkdir(connectionDir('alpha'), { recursive: true })
        const google = { name: 'Google', provider: 'google', models: ['gemini-4-argon', 'gemini-3.8-flash'], extraModels: [], createdAt: '2026-12-04T00:00:00.000Z' }
        await writeFile(connectionConfigPath('alpha'), JSON.stringify(google, null, 4), 'utf8')
        await writeBoxDefault({ connectionId: 'alpha', model: 'gemini-4-argon' })

        await migrateConnections()

        expect((await loadConnectionFromDisk('alpha')).config.models).toEqual(['gemini-4-carbon', 'gemini-3.8-flash'])
        expect(await readBoxDefault()).toEqual({ connectionId: 'alpha', model: 'gemini-4-carbon' })
    })

    async function seedPinnedOn(connection: { provider: Provider; models: string[]; baseUrl?: string }) {
        await mkdir(connectionDir('alpha'), { recursive: true })
        await writeFile(connectionConfigPath('alpha'), JSON.stringify({ name: 'Alpha', extraModels: [], createdAt: '2026-12-04T00:00:00.000Z', ...connection }, null, 4), 'utf8')
        const pin = { connectionId: 'alpha', provider: connection.provider, model: 'gemini-4-argon' }
        await seedAgent('seo', { ...pin, backups: [{ connectionId: 'alpha', model: 'gemini-4-argon' }] }, {})
        await writeSchedule('seo', { name: 'Weekly ranks', body: 'Check the ranks.', cron: '0 8 * * 1', ...pin })
        await writeTrigger('seo', { name: 'Inbound', body: 'Answer them.', ...pin })
        await writeBoxBackups({ backups: [{ connectionId: 'alpha', model: 'gemini-4-argon' }], rerunCreditLastResort: false })
    }

    async function pinnedModels() {
        return {
            agent: (await readConfig('seo')).model,
            schedule: (await listSchedules('seo'))[0].model,
            trigger: (await listTriggers('seo'))[0].model,
            backup: (await readBoxBackups()).backups[0].model,
            ownBackup: ((await readConfig('seo')).backups as Array<{ model: string }>)[0].model,
        }
    }

    // A pin is run as written: left on Argon, every run of that coworker or automation still fails.
    it("moves the coworkers, automations, backups and a coworker's own backups pinned on Gemini 4 Argon", async () => {
        await seedPinnedOn({ provider: 'google', models: ['gemini-4-argon'] })

        await reconcileConnections()

        const carbon = 'gemini-4-carbon'
        expect(await pinnedModels()).toEqual({ agent: carbon, schedule: carbon, trigger: carbon, backup: carbon, ownBackup: carbon })
    })

    it('leaves the same id alone on a connection that is not Google', async () => {
        await seedPinnedOn({ provider: 'custom', baseUrl: 'https://llm.example.com/v1', models: ['gemini-4-argon'] })

        await reconcileConnections()

        const argon = 'gemini-4-argon'
        expect((await loadConnectionFromDisk('alpha')).config.models).toEqual([argon])
        expect(await pinnedModels()).toEqual({ agent: argon, schedule: argon, trigger: argon, backup: argon, ownBackup: argon })
    })

    // The hub's daily sweep names a model its provider retired after this build (RER-1465).
    const retiredOpus = { provider: 'anthropic' as const, from: 'claude-opus-5', to: 'claude-opus-5-5' }

    async function seedRoutesOn(model: string) {
        const route = { id: 'code', name: 'Code', description: 'asks for code', examples: [], pick: { connectionId: 'alpha', model }, effort: null, template: null }
        await writeBoxRoutes({ enabled: true, routes: [route] })
        await writeRoutesOfSpace('space-1', [route])
        const config = await readConfig('seo')
        await writeFile(configPath('seo'), JSON.stringify({ ...config, smartRouting: true, routes: [route] }, null, 4), 'utf8')
    }

    it('moves every pin of a model its provider retired, routes included, and says how many coworkers moved', async () => {
        await seedPinnedOn({ provider: 'anthropic', models: ['claude-opus-5', 'claude-sonnet-5'] })
        await writeFile(configPath('seo'), (await readFile(configPath('seo'), 'utf8')).replaceAll('gemini-4-argon', 'claude-opus-5'), 'utf8')
        for (const schedule of await listSchedules('seo')) await writeSchedule('seo', { ...schedule, model: 'claude-opus-5' })
        for (const trigger of await listTriggers('seo')) await writeTrigger('seo', { ...trigger, model: 'claude-opus-5' })
        await writeBoxBackups({ backups: [{ connectionId: 'alpha', model: 'claude-opus-5' }], rerunCreditLastResort: false })
        await writeBoxDefault({ connectionId: 'alpha', model: 'claude-opus-5' })
        await seedRoutesOn('claude-opus-5')

        expect(await retireModels([retiredOpus])).toEqual({ agentsMoved: 1 })

        const opus = 'claude-opus-5-5'
        expect((await loadConnectionFromDisk('alpha')).config.models).toEqual([opus, 'claude-sonnet-5'])
        expect(await readBoxDefault()).toEqual({ connectionId: 'alpha', model: opus })
        expect(await pinnedModels()).toEqual({ agent: opus, schedule: opus, trigger: opus, backup: opus, ownBackup: opus })
        expect((await readBoxRoutes()).routes[0].pick?.model).toBe(opus)
        expect((await readSpaceRoutes())['space-1'][0].pick?.model).toBe(opus)
        const own = await readConfig('seo')
        expect((own.routes as Array<{ pick: { model: string } }>)[0].pick.model).toBe(opus)
        expect(own.smartRouting).toBe(true)
    })

    it('drops the coworkers a live engine holds loaded, so the next run reads the successor', async () => {
        await seedPinnedOn({ provider: 'anthropic', models: ['claude-opus-5', 'claude-sonnet-5'] })
        await writeFile(configPath('seo'), (await readFile(configPath('seo'), 'utf8')).replaceAll('gemini-4-argon', 'claude-opus-5'), 'utf8')
        expect((await getAgent('seo')).config.model).toBe('claude-opus-5')

        await retireModels([retiredOpus])

        expect((await getAgent('seo')).config.model).toBe('claude-opus-5-5')
    })

    it('leaves a retired id alone on another provider, and a second sweep moves nothing', async () => {
        await seedPinnedOn({ provider: 'openrouter', models: ['claude-opus-5'] })
        await writeFile(configPath('seo'), (await readFile(configPath('seo'), 'utf8')).replaceAll('gemini-4-argon', 'claude-opus-5'), 'utf8')

        expect(await retireModels([retiredOpus])).toEqual({ agentsMoved: 0 })
        expect((await loadConnectionFromDisk('alpha')).config.models).toEqual(['claude-opus-5'])
        expect((await readConfig('seo')).model).toBe('claude-opus-5')
    })

    it('provisions the keyless Rerun connection', async () => {
        await migrateConnections()
        expect((await listConnections()).some(c => c.id === RERUN_CONNECTION_ID)).toBe(true)
        expect(await readFile(connectionsMigratedPath(), 'utf8')).toMatch(/\d{4}-\d{2}-\d{2}T/)
    })
})
