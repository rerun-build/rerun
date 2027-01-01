// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { entry, resetCatalog, useRegistry } from './services.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { patchVaultItem } from '@/lib/engine/vault-client'
import { type RegistryEntry, upsertRegistryEntry } from '@/lib/services/registry'
import { syncAppConnector } from '@rerun/cloud/apps.server'
import { markComposioAuthorized, markServiceAuthorized, resetServiceConnection } from './service-sign-in.service'

beforeEach(resetCatalog)

// The web's MCP sign-in marks an app active once its token is on the box. A Composio or managed app is
// marked by what verified its own account: its registry entry is a file the coworker can write, so an
// MCP sign-in of the same key never makes it act.
describe('markServiceAuthorized', () => {
    it('activates an MCP app waiting for its sign-in', async () => {
        useRegistry({ services: { notion: entry({ status: 'needs_auth' }) } })
        await markServiceAuthorized('agent', 'notion')

        expect(vi.mocked(upsertRegistryEntry).mock.calls[0][3]).toMatchObject({ status: 'active' })
    })

    it.each([
        ['Composio', { composio: { toolkit: 'gmail', serverName: 'gmail' } }],
        ['managed', { managed: { provider: 'typeform', serverName: 'typeform' } }],
    ])('leaves a %s app as it is', async (_kind, over) => {
        useRegistry({ services: { app: entry({ status: 'needs_auth', ...(over as Partial<RegistryEntry>) }) } })
        await markServiceAuthorized('agent', 'app')

        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })
})

describe('markComposioAuthorized', () => {
    const gmailEntry = (over: Partial<RegistryEntry> = {}) => entry({ status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_old', accountLabel: 'a@example.com' }, label: 'a@example.com', ...over })

    it('names the account after the email its sign-in read', async () => {
        useRegistry({ services: { gmail: gmailEntry() } })
        await markComposioAuthorized('agent', 'gmail', 'ca_new', 'b@example.com')

        expect(vi.mocked(upsertRegistryEntry).mock.calls[0][3]).toMatchObject({ status: 'active', label: 'b@example.com', composio: { connectedAccountId: 'ca_new', accountLabel: 'b@example.com' } })
    })

    it('drops the email of the account it replaced when the new one cannot be named', async () => {
        useRegistry({ services: { gmail: gmailEntry() } })
        await markComposioAuthorized('agent', 'gmail', 'ca_new')

        const written = vi.mocked(upsertRegistryEntry).mock.calls[0][3]
        expect(written).not.toHaveProperty('label')
        expect(written.composio).not.toHaveProperty('accountLabel')
        expect(patchVaultItem).not.toHaveBeenCalled()
    })

    it('clears it on the Vault entry the coworker borrows, which a registry write cannot', async () => {
        useRegistry({ services: { gmail: gmailEntry({ vaultItemId: 'item-1' }) } })
        await markComposioAuthorized('agent', 'gmail', 'ca_new')

        expect(patchVaultItem).toHaveBeenCalledWith({}, 'item-1', { label: null })
    })

    it('keeps a numbered name when the new account cannot be named', async () => {
        useRegistry({ services: { 'gmail@k3x9ab': gmailEntry({ label: 'Gmail 2', composio: { toolkit: 'gmail', serverName: 'gmail-k3x9ab' } }) } })
        await markComposioAuthorized('agent', 'gmail@k3x9ab', 'ca_new')

        expect(vi.mocked(upsertRegistryEntry).mock.calls[0][3]).toMatchObject({ label: 'Gmail 2' })
        expect(patchVaultItem).not.toHaveBeenCalled()
    })
})

describe('resetServiceConnection', () => {
    const app = { appSlug: 'whatsapp', serverName: 'whatsapp_pro' }

    it('keeps a paid app as it is while its coworker still holds accounts, its connector brought in line with them', async () => {
        useRegistry({ services: { 'whatsapp-pro': entry({ status: 'needs_auth', app }) } })
        vi.mocked(syncAppConnector).mockResolvedValue(2)

        await expect(resetServiceConnection('agent', 'whatsapp-pro')).resolves.toEqual({ mode: 'auth', app })
        expect(vi.mocked(syncAppConnector).mock.calls.at(-1)?.slice(1)).toEqual(['agent', 'whatsapp'])
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('sends a coworker with no account back to the picker', async () => {
        useRegistry({ services: { 'whatsapp-pro': entry({ status: 'active', app: { ...app, accountLabel: 'Shop' } }) } })
        vi.mocked(syncAppConnector).mockResolvedValue(0)

        await expect(resetServiceConnection('agent', 'whatsapp-pro')).resolves.toEqual({ mode: 'auth', app })
        expect(vi.mocked(upsertRegistryEntry).mock.calls[0][3]).toMatchObject({ status: 'needs_auth', app })
        expect(vi.mocked(upsertRegistryEntry).mock.calls[0][3].app).not.toHaveProperty('accountLabel')
    })
})
