import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-from-agent-keys-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { readFile, rm } = await import('node:fs/promises')
const { createServer } = await import('../server.js')
const { migrate } = await import('../../db/migrate.js')
const { vaultDir, vaultItemEnvPath } = await import('../../config/paths.js')
const { forgetVaultCache } = await import('../../vault/store.js')

const app = createServer()

type Summary = { id: string; kind: string; name: string; envKeys: string[]; agentIds: string[]; createdBy: string | null }

function send(method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function json<T>(res: Response): Promise<T> {
    return (await res.json()) as T
}

async function createAgent(name: string): Promise<string> {
    const res = await send('POST', '/agents', { config: { name } })
    expect(res.status).toBe(201)
    return (await json<{ id: string }>(res)).id
}

const keysOf = async (agentId: string) => (await json<{ keys: string[] }>(await send('GET', `/agents/${agentId}/keys`))).keys

beforeAll(() => migrate())

beforeEach(async () => {
    await rm(vaultDir(), { recursive: true, force: true })
    forgetVaultCache()
})

describe('POST /vault/from-agent-keys', () => {
    it('moves a variable of a coworker into a new secret, and never hands its value back', async () => {
        const holder = await createAgent('Holder')
        const reader = await createAgent('Reader')
        expect((await send('PATCH', `/agents/${holder}/keys`, { set: { SERPER_API_KEY: 'serper_very_secret', OTHER_KEY: 'stays' } })).status).toBe(200)

        const res = await send('POST', '/vault/from-agent-keys', { agentId: holder, keys: ['SERPER_API_KEY'], name: 'Serper', agentIds: [reader], createdBy: 'user-1' })
        expect(res.status).toBe(201)
        const text = await res.text()
        expect(text).not.toContain('serper_very_secret')
        const item = JSON.parse(text) as Summary
        expect(item).toMatchObject({ kind: 'secret', name: 'Serper', envKeys: ['SERPER_API_KEY'], agentIds: [reader], createdBy: 'user-1' })
        expect(await readFile(vaultItemEnvPath(item.id), 'utf8')).toContain('serper_very_secret')
        expect(await keysOf(holder)).toEqual(['OTHER_KEY'])
    })

    it('refuses a variable the coworker does not hold, naming only the ones it does', async () => {
        const holder = await createAgent('Holder without')
        await send('PATCH', `/agents/${holder}/keys`, { set: { KNOWN_KEY: 'known_value' } })

        const res = await send('POST', '/vault/from-agent-keys', { agentId: holder, keys: ['MISSING_KEY'], name: 'Missing' })
        expect(res.status).toBe(400)
        const text = await res.text()
        expect(text).toContain('KNOWN_KEY')
        expect(text).not.toContain('known_value')
        expect(await json(await send('GET', '/vault'))).toEqual({ items: [] })
        expect(await keysOf(holder)).toEqual(['KNOWN_KEY'])
    })

    it('leaves the variable in place when the secret is refused', async () => {
        const holder = await createAgent('Holder conflicted')
        const reader = await createAgent('Reader conflicted')
        expect((await send('POST', '/vault', { kind: 'secret', name: 'Already', env: { CLASHING_KEY: 'vault' }, agentIds: [reader] })).status).toBe(201)
        await send('PATCH', `/agents/${holder}/keys`, { set: { CLASHING_KEY: 'own' } })

        const res = await send('POST', '/vault/from-agent-keys', { agentId: holder, keys: ['CLASHING_KEY'], name: 'Clash', agentIds: [reader] })
        expect(res.status).toBe(409)
        expect(await keysOf(holder)).toEqual(['CLASHING_KEY'])
    })

    it('answers 404 for a coworker that does not exist', async () => {
        expect((await send('POST', '/vault/from-agent-keys', { agentId: 'nobody', keys: ['A_KEY'], name: 'A' })).status).toBe(404)
    })
})
