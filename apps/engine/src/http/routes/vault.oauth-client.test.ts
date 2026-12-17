import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-oauth-client-'))

const { describe, expect, it } = await import('vitest')
const { vaultRoutes } = await import('./vault.js')

const send = (method: string, path: string, body?: unknown) => vaultRoutes.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function createItem(body: Record<string, unknown>): Promise<string> {
    const res = await send('POST', '/', body)
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: string }).id
}

const withClient = (client: Record<string, unknown>, env: Record<string, string> = {}) =>
    createItem({ kind: 'mcp', name: 'X Ads', status: 'needs_auth', mcpServers: [{ name: 'x-ads', url: 'https://ads-api.x.com/mcp' }], oauth: { serverName: 'x-ads', url: 'https://ads-api.x.com/mcp', client }, env })

// RER-1282: a server that registers no client signs in with the OAuth app the person made for it.
describe('GET /vault/:id/oauth-client', () => {
    it('keeps the app in item.json and its secret only in the .env, handed to the hub on its own route', async () => {
        const id = await withClient({ clientId: 'cid', tokenAuthMethod: 'client_secret_basic', secretVar: 'VAULT_X_ADS_OAUTH_CLIENT_SECRET' }, { VAULT_X_ADS_OAUTH_CLIENT_SECRET: 'very-secret' })
        const read = (await (await send('GET', `/${id}`)).json()) as { oauth: unknown }
        expect(read.oauth).toEqual({ serverName: 'x-ads', url: 'https://ads-api.x.com/mcp', client: { clientId: 'cid', tokenAuthMethod: 'client_secret_basic', secretVar: 'VAULT_X_ADS_OAUTH_CLIENT_SECRET' } })
        expect(JSON.stringify(read)).not.toContain('very-secret')

        const res = await send('GET', `/${id}/oauth-client`)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ clientId: 'cid', tokenAuthMethod: 'client_secret_basic', clientSecret: 'very-secret' })
    })

    it('answers a public client without a secret, sent in the body by default', async () => {
        const id = await withClient({ clientId: 'public-id' })
        expect(await (await send('GET', `/${id}/oauth-client`)).json()).toEqual({ clientId: 'public-id', tokenAuthMethod: 'client_secret_post' })
    })

    it('answers 404 for an item without an app of its own', async () => {
        const id = await createItem({ kind: 'secret', name: 'Key', env: { A_KEY: 'v' } })
        expect((await send('GET', `/${id}/oauth-client`)).status).toBe(404)
        expect((await send('GET', '/missing/oauth-client')).status).toBe(404)
    })
})
