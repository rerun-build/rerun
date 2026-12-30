import { afterEach, describe, expect, it, vi } from 'vitest'

import { managedTokenBundle } from '@/lib/managed/oauth'
import { managedProviders } from '@/lib/managed/registry'
import { PRE_REGISTERED_CLIENTS, engineRefreshFields } from '@/lib/mcp-oauth'

// Walks every client Rerun owns, so a new provider or a new `refreshEndpoint` client is held to it too.

afterEach(() => vi.unstubAllEnvs())

describe('a Rerun-owned OAuth secret never reaches the engine', () => {
    it('hands every managed provider to the engine without its secret, marked for a hub refresh', () => {
        for (const provider of managedProviders()) {
            vi.stubEnv(provider.oauth.clientIdEnv, `${provider.id}-id`)
            vi.stubEnv(provider.oauth.clientSecretEnv, `${provider.id}-secret`)
            const bundle = managedTokenBundle(provider, { accessToken: 'at', refreshToken: 'rt' })
            expect(bundle, provider.id).not.toHaveProperty('clientSecret')
            expect(bundle.hubRefresh, provider.id).toBe(true)
        }
    })

    it('marks every pre-registered client whose tokens expire for a hub refresh, with no secret', () => {
        const expiring = PRE_REGISTERED_CLIENTS.filter(client => client.refreshEndpoint)
        expect(expiring.length).toBeGreaterThan(0)
        for (const entry of expiring) {
            expect(new URL(entry.refreshEndpoint!).protocol, entry.mcpOrigin).toBe('https:')
            // The hub refreshes only for a client it holds a secret for.
            expect(entry.clientSecretEnv, entry.mcpOrigin).toBeDefined()
            vi.stubEnv(entry.clientIdEnv, `${entry.mcpOrigin}-id`)
            vi.stubEnv(entry.clientSecretEnv!, `${entry.mcpOrigin}-secret`)
            const fields = engineRefreshFields({ mcpUrl: entry.mcpOrigin, clientId: `${entry.mcpOrigin}-id`, refreshToken: 'rt' })
            expect(fields, entry.mcpOrigin).toEqual({ hubRefresh: true })
        }
    })
})
