import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-connection-models-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { randomBytes } = await import('node:crypto')
const { RERUN_CONNECTION_ID } = await import('@rerun/contracts')
const { connectionEnvPath, connectionsDir, dataVersionPath } = await import('../config/paths.js')
const { unloadConnection } = await import('../connections/registry.js')
const { createConnection } = await import('../connections/store.js')
const { loadConnectionFromDisk } = await import('../connections/loader.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')
const { resetKeyringForTests } = await import('../secrets/keyring.js')
const { sealContent } = await import('../secrets/seal.js')

const modelsOf = async (id: string) => (await loadConnectionFromDisk(id)).config.models
const connectionJson = async (id: string) => JSON.parse(await readFile(resolve(connectionsDir(), id, 'connection.json'), 'utf8'))

beforeEach(async () => {
    unloadConnection(RERUN_CONNECTION_ID)
    await rm(dataVersionPath(), { force: true })
    await rm(connectionsDir(), { recursive: true, force: true })
})

const CODEX_SEALED = { name: 'Codex', provider: 'codex', models: ['gpt-6-sol'], env: 'CODEX_OAUTH_TOKEN=t' } as const

async function expectSealedConnectionLeftAlone(step: (typeof DATA_DIR_MIGRATIONS)[number], sealed: { name: string; provider: 'codex' | 'google' | 'antigravity' | 'claude'; models: readonly string[]; env: string } = CODEX_SEALED) {
    const connection = await createConnection({ name: sealed.name, provider: sealed.provider, models: [...sealed.models], extraModels: [], keys: {} })
    await writeFile(connectionEnvPath(connection.id), sealContent(sealed.env, 'env', { id: '8888888888888888', key: randomBytes(32) }), 'utf8')
    resetKeyringForTests()
    try {
        await expect(step.up()).resolves.toBeUndefined()
        expect((await connectionJson(connection.id)).models).toEqual(sealed.models)
    } finally {
        await rm(connectionsDir(), { recursive: true, force: true })
        resetKeyringForTests()
    }
}

async function writeUnreadableConnection() {
    await mkdir(resolve(connectionsDir(), 'broken'), { recursive: true })
    await writeFile(resolve(connectionsDir(), 'broken', 'connection.json'), 'not json', 'utf8')
}

describe('v6 to v7: gpt-6-2-models', () => {
    const gpt62 = DATA_DIR_MIGRATIONS.find(s => s.id === 'gpt-6-2-models')!

    // The connections a box carried before GPT-6.2, curated the way their owners left them.
    async function connectionsFromV6() {
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol', 'gpt-6-luna'], extraModels: [], keys: {} })
        const openai = await createConnection({ name: 'OpenAI', provider: 'openai', models: ['gpt-6-astra'], extraModels: [], keys: {} })
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-opus-5.5'], extraModels: ['openai/gpt-6.2-sol'], keys: {} })
        const anthropic = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-opus-5-5'], extraModels: [], keys: {} })
        return { codex: codex.id, openai: openai.id, openrouter: openrouter.id, anthropic: anthropic.id }
    }

    it('switches GPT-6.2 on after the models already there, from v6', async () => {
        const ids = await connectionsFromV6()
        await writeDataVersion(6)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.codex)).toEqual(['gpt-6-sol', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra'])
        expect(await modelsOf(ids.openai)).toEqual(['gpt-6-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra'])
        expect(await modelsOf(ids.openrouter)).toEqual(['anthropic/claude-opus-5.5', 'openai/gpt-6.2-astra', 'openai/gpt-6.3-astra', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6', 'google/gemini-helium'])
        expect(await modelsOf(ids.anthropic)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])
    })

    it('keeps a model already switched on where it is, and replays without harm', async () => {
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6.2-astra', 'gpt-6-sol'], extraModels: [], keys: {} })
        await gpt62.up()
        await gpt62.up()
        expect(await modelsOf(codex.id)).toEqual(['gpt-6.2-astra', 'gpt-6-sol', 'gpt-6.2-sol'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol'], extraModels: [], keys: {} })
        await expect(gpt62.up()).resolves.toBeUndefined()
        expect(await modelsOf(codex.id)).toEqual(['gpt-6-sol', 'gpt-6.2-sol', 'gpt-6.2-astra'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(gpt62)
    })
})

describe('v12 to v13: gpt-6-3-models', () => {
    const gpt63 = DATA_DIR_MIGRATIONS.find(s => s.id === 'gpt-6-3-models')!

    // The connections a box carried before GPT-6.3, curated the way their owners left them.
    async function connectionsFromV12() {
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol', 'gpt-6.2-astra'], extraModels: [], keys: {} })
        const openai = await createConnection({ name: 'OpenAI', provider: 'openai', models: ['gpt-6-astra'], extraModels: [], keys: {} })
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-opus-5.5'], extraModels: [], keys: {} })
        const anthropic = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-opus-5-5'], extraModels: [], keys: {} })
        return { codex: codex.id, openai: openai.id, openrouter: openrouter.id, anthropic: anthropic.id }
    }

    it('switches GPT-6.3 Astra on after the models already there, from v12', async () => {
        const ids = await connectionsFromV12()
        await writeDataVersion(12)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.codex)).toEqual(['gpt-6-sol', 'gpt-6.2-astra', 'gpt-6.3-astra'])
        expect(await modelsOf(ids.openai)).toEqual(['gpt-6-astra', 'gpt-6.3-astra'])
        expect(await modelsOf(ids.openrouter)).toEqual(['anthropic/claude-opus-5.5', 'openai/gpt-6.3-astra', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6', 'google/gemini-helium'])
        expect(await modelsOf(ids.anthropic)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])
    })

    it('keeps a model already switched on where it is, leaves one added by hand alone, and replays without harm', async () => {
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6.3-astra', 'gpt-6-sol'], extraModels: [], keys: {} })
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-opus-5.5'], extraModels: ['openai/gpt-6.3-astra'], keys: {} })
        await gpt63.up()
        await gpt63.up()
        expect(await modelsOf(codex.id)).toEqual(['gpt-6.3-astra', 'gpt-6-sol'])
        expect(await modelsOf(openrouter.id)).toEqual(['anthropic/claude-opus-5.5'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol'], extraModels: [], keys: {} })
        await expect(gpt63.up()).resolves.toBeUndefined()
        expect(await modelsOf(codex.id)).toEqual(['gpt-6-sol', 'gpt-6.3-astra'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(gpt63)
    })
})

describe('v13 to v14: gemini-4-models', () => {
    const gemini4 = DATA_DIR_MIGRATIONS.find(s => s.id === 'gemini-4-models')!

    // The connections a box carried before Gemini 4 Neon and Hydrogen, curated the way their owners left them.
    async function connectionsFromV13() {
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-carbon', 'gemini-3.8-flash'], extraModels: [], keys: {} })
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['google/gemini-3.8-flash'], extraModels: [], keys: {} })
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol', 'gpt-6.3-astra'], extraModels: [], keys: {} })
        return { google: google.id, openrouter: openrouter.id, codex: codex.id }
    }

    it('switches Gemini 4 Neon and Hydrogen on after the models already there, from v13', async () => {
        const ids = await connectionsFromV13()
        await writeDataVersion(13)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.google)).toEqual(['gemini-4-carbon', 'gemini-3.8-flash', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-helium'])
        expect(await modelsOf(ids.openrouter)).toEqual(['google/gemini-3.8-flash', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6', 'google/gemini-helium'])
        expect(await modelsOf(ids.codex)).toEqual(['gpt-6-sol', 'gpt-6.3-astra'])
    })

    it('keeps a model already switched on where it is, leaves one added by hand alone, and replays without harm', async () => {
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-hydrogen', 'gemini-4-carbon'], extraModels: ['gemini-4-neon'], keys: {} })
        await gemini4.up()
        await gemini4.up()
        expect(await modelsOf(google.id)).toEqual(['gemini-4-hydrogen', 'gemini-4-carbon'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-carbon'], extraModels: [], keys: {} })
        await expect(gemini4.up()).resolves.toBeUndefined()
        expect(await modelsOf(google.id)).toEqual(['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(gemini4, { name: 'Google', provider: 'google', models: ['gemini-4-carbon'], env: 'GOOGLE_GENERATIVE_AI_API_KEY=k' })
    })
})

describe('v14 to v15: gemini-helium', () => {
    const helium = DATA_DIR_MIGRATIONS.find(s => s.id === 'gemini-helium')!

    // The connections a box carried before Gemini Helium, curated the way their owners left them, the
    // Google AI one with what the hub's sweep wrote on it.
    async function connectionsFromV14() {
        const agy = await createConnection({ name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-4-hydrogen', 'agy/gemini-4-neon'], extraModels: [], keys: {} })
        const swept = { ...(await connectionJson(agy.id)), modelWindows: { 'agy/gemini-4-krypton': 1_000_000 }, catalogSyncedAt: '2026-12-19T06:00:00.000Z' }
        await writeFile(resolve(connectionsDir(), agy.id, 'connection.json'), JSON.stringify(swept), 'utf8')
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-hydrogen'], extraModels: [], keys: {} })
        return { agy: agy.id, google: google.id }
    }

    it('switches Gemini Helium on after the models already there, from v14, and keeps what the sweep wrote', async () => {
        const ids = await connectionsFromV14()
        await writeDataVersion(14)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.agy)).toEqual(['agy/gemini-4-hydrogen', 'agy/gemini-4-neon', 'agy/gemini-helium'])
        expect(await connectionJson(ids.agy)).toMatchObject({ modelWindows: { 'agy/gemini-4-krypton': 1_000_000 }, catalogSyncedAt: '2026-12-19T06:00:00.000Z' })
        expect(await modelsOf(ids.google)).toEqual(['gemini-4-hydrogen', 'gemini-helium'])
    })

    it('keeps a Helium already switched on where it is, leaves one added by hand alone, and replays without harm', async () => {
        const swept = await createConnection({ name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-helium', 'agy/gemini-4-hydrogen'], extraModels: [], keys: {} })
        const byHand = await createConnection({ name: 'Gemini 2', provider: 'antigravity', models: ['agy/gemini-4-hydrogen'], extraModels: ['agy/gemini-helium'], keys: {} })
        await helium.up()
        await helium.up()
        expect(await modelsOf(swept.id)).toEqual(['agy/gemini-helium', 'agy/gemini-4-hydrogen'])
        expect(await modelsOf(byHand.id)).toEqual(['agy/gemini-4-hydrogen'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const agy = await createConnection({ name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-4-hydrogen'], extraModels: [], keys: {} })
        await expect(helium.up()).resolves.toBeUndefined()
        expect(await modelsOf(agy.id)).toEqual(['agy/gemini-4-hydrogen', 'agy/gemini-helium'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(helium, { name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-4-hydrogen'], env: 'ANTIGRAVITY_OAUTH_REFRESH_TOKEN=t' })
    })
})

describe('v15 to v16: claude-5-6-models', () => {
    const claude56 = DATA_DIR_MIGRATIONS.find(s => s.id === 'claude-5-6-models')!

    // The connections a box carried before Claude 5.6, curated the way their owners left them, the
    // subscription with what the hub's sweep wrote on it.
    async function connectionsFromV15() {
        const claude = await createConnection({ name: 'Claude', provider: 'claude', models: ['claude-sonnet-5-5', 'claude-opus-5-5'], extraModels: [], keys: {} })
        const swept = { ...(await connectionJson(claude.id)), modelWindows: { 'claude-mythos-5': 1_000_000 }, catalogSyncedAt: '2026-12-21T06:00:00.000Z' }
        await writeFile(resolve(connectionsDir(), claude.id, 'connection.json'), JSON.stringify(swept), 'utf8')
        const anthropic = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-fable-5-2', 'claude-opus-5-5'], extraModels: [], keys: {} })
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-sonnet-5.5'], extraModels: [], keys: {} })
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: ['gpt-6-sol'], extraModels: [], keys: {} })
        return { claude: claude.id, anthropic: anthropic.id, openrouter: openrouter.id, codex: codex.id }
    }

    it('switches Opus 5.6 and Sonnet 5.6 on after the models already there, from v15, and keeps what the sweep wrote', async () => {
        const ids = await connectionsFromV15()
        await writeDataVersion(15)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.claude)).toEqual(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])
        expect(await connectionJson(ids.claude)).toMatchObject({ modelWindows: { 'claude-mythos-5': 1_000_000 }, catalogSyncedAt: '2026-12-21T06:00:00.000Z' })
        expect(await modelsOf(ids.anthropic)).toEqual(['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])
        expect(await modelsOf(ids.openrouter)).toEqual(['anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6', 'google/gemini-helium'])
        expect(await modelsOf(ids.codex)).toEqual(['gpt-6-sol'])
    })

    it('keeps a 5.6 already switched on where it is, leaves one added by hand alone, and replays without harm', async () => {
        const swept = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-opus-5-6', 'claude-opus-5-5'], extraModels: [], keys: {} })
        const byHand = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-sonnet-5.5'], extraModels: ['anthropic/claude-opus-5.6'], keys: {} })
        await claude56.up()
        await claude56.up()
        expect(await modelsOf(swept.id)).toEqual(['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-6'])
        expect(await modelsOf(byHand.id)).toEqual(['anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.6'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const claude = await createConnection({ name: 'Claude', provider: 'claude', models: ['claude-sonnet-5-5'], extraModels: [], keys: {} })
        await expect(claude56.up()).resolves.toBeUndefined()
        expect(await modelsOf(claude.id)).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(claude56, { name: 'Claude', provider: 'claude', models: ['claude-sonnet-5-5'], env: 'CLAUDE_CODE_OAUTH_TOKEN=t' })
    })
})

describe('v16 to v17: gemini-helium-api', () => {
    const heliumApi = DATA_DIR_MIGRATIONS.find(s => s.id === 'gemini-helium-api')!

    // A Google key swept every morning since Helium came out and never offered it, as on the box of the
    // customer who reported it (RER-1695), next to an OpenRouter key and a Google AI plan that has it.
    async function connectionsFromV16() {
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'], extraModels: [], keys: {} })
        const swept = { ...(await connectionJson(google.id)), modelWindows: { 'gemini-4-krypton': 1_000_000 }, catalogSyncedAt: '2026-12-24T05:43:30.508Z' }
        await writeFile(resolve(connectionsDir(), google.id, 'connection.json'), JSON.stringify(swept), 'utf8')
        const openrouter = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-sonnet-5.6', 'google/gemini-4-argon'], extraModels: [], keys: {} })
        const agy = await createConnection({ name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-4-hydrogen', 'agy/gemini-helium'], extraModels: [], keys: {} })
        const anthropic = await createConnection({ name: 'Anthropic', provider: 'anthropic', models: ['claude-sonnet-5-6'], extraModels: [], keys: {} })
        return { google: google.id, openrouter: openrouter.id, agy: agy.id, anthropic: anthropic.id }
    }

    it('switches Gemini Helium on after the models already there, from v16, and keeps what the sweep wrote', async () => {
        const ids = await connectionsFromV16()
        await writeDataVersion(16)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(await modelsOf(ids.google)).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-helium'])
        expect(await connectionJson(ids.google)).toMatchObject({ modelWindows: { 'gemini-4-krypton': 1_000_000 }, catalogSyncedAt: '2026-12-24T05:43:30.508Z' })
        expect(await modelsOf(ids.openrouter)).toEqual(['anthropic/claude-sonnet-5.6', 'google/gemini-4-argon', 'google/gemini-helium'])
        expect(await modelsOf(ids.agy)).toEqual(['agy/gemini-4-hydrogen', 'agy/gemini-helium'])
        expect(await modelsOf(ids.anthropic)).toEqual(['claude-sonnet-5-6'])
    })

    it('keeps a Helium already switched on where it is, leaves one added by hand alone, and replays without harm', async () => {
        const swept = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-helium', 'gemini-4-hydrogen'], extraModels: [], keys: {} })
        const byHand = await createConnection({ name: 'OpenRouter', provider: 'openrouter', models: ['anthropic/claude-sonnet-5.6'], extraModels: ['google/gemini-helium'], keys: {} })
        await heliumApi.up()
        await heliumApi.up()
        expect(await modelsOf(swept.id)).toEqual(['gemini-helium', 'gemini-4-hydrogen'])
        expect(await modelsOf(byHand.id)).toEqual(['anthropic/claude-sonnet-5.6'])
    })

    it('leaves a connection it cannot read as it is', async () => {
        await writeUnreadableConnection()
        const google = await createConnection({ name: 'Google', provider: 'google', models: ['gemini-4-hydrogen'], extraModels: [], keys: {} })
        await expect(heliumApi.up()).resolves.toBeUndefined()
        expect(await modelsOf(google.id)).toEqual(['gemini-4-hydrogen', 'gemini-helium'])
    })

    it('leaves a connection whose keys are sealed as it is while the engine holds no key', async () => {
        await expectSealedConnectionLeftAlone(heliumApi, { name: 'Google', provider: 'google', models: ['gemini-4-hydrogen'], env: 'GOOGLE_GENERATIVE_AI_API_KEY=k' })
    })
})
