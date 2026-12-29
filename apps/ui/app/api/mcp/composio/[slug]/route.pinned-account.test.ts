// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { context, request, resetComposioRoute, toolCall, WORKSPACE_ID } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { composioUserId, composioVaultOwnUserId, executeTool, getConnectedAccount } from '@/lib/composio/client'
import { getVaultItem, patchVaultItem } from '@/lib/engine/vault-client'
import type { EngineConnection } from '@/lib/engine/types'
import { readRegistry, type RegistryEntry, upsertRegistryEntry } from '@/lib/services/registry'
import { POST } from './route'

// Composio keeps every account a sign-in page made under the user it was opened for, finished in this
// browser or another. A tool acts only through the account a finished sign-in recorded.

const conn: EngineConnection = { baseUrl: 'https://box.test', apiKey: 'k' }

function coworkerEntry(entry: Partial<RegistryEntry>) {
    const gmail: RegistryEntry = { config: {}, mcpServers: ['gmail'], envKeys: [], skills: [], installedAt: '2026-12-01T08:00:00Z', status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail' }, ...entry }
    vi.mocked(readRegistry).mockResolvedValue({ services: { gmail } })
}

const vaultEntry = (over: Record<string, unknown>) => ({ id: 'item-1', kind: 'service', slug: 'gmail', name: 'Gmail', status: 'active', agentIds: ['engine-own'], sharedWithAll: false, composio: { toolkit: 'gmail', serverName: 'gmail' }, config: {}, mcpServers: [], skills: [], envKeys: [], tokens: [], createdBy: null, createdAt: '', updatedAt: '', ...over })

function composioHolds(id: string, userId: string) {
    vi.mocked(getConnectedAccount).mockImplementation(async (_project, asked) => {
        if (asked !== id) throw new Error(`unexpected account ${asked}`)
        return { id, userId, authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail' }
    })
}

async function errorOf(response: Response): Promise<string> {
    const body = await response.json()
    return JSON.parse(body.result.content[0].text).error
}

beforeEach(() => {
    resetComposioRoute()
    vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
})

describe('a Composio account no finished sign-in recorded', () => {
    it('is never used by a coworker whose app still waits for its sign-in', async () => {
        coworkerEntry({ status: 'needs_auth' })

        const error = await errorOf(await POST(request(toolCall('GMAIL_SEND_EMAIL')), context()))

        expect(executeTool).not.toHaveBeenCalled()
        expect(error).toMatch(/^Gmail is not connected yet\./)
    })

    it('is never used through a Vault entry that still waits for its sign-in', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(vaultEntry({ status: 'needs_auth' }) as never)

        const error = await errorOf(await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context()))

        expect(executeTool).not.toHaveBeenCalled()
        expect(error).toMatch(/^Gmail is not connected yet\./)
    })

    it('is never one the box names for another user', async () => {
        coworkerEntry({ composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_elsewhere' } })
        composioHolds('ca_elsewhere', composioUserId('agent-foreign'))

        await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

        expect(executeTool).not.toHaveBeenCalled()
    })
})

describe('the account a finished sign-in recorded', () => {
    it('is the one a coworker acts through', async () => {
        coworkerEntry({ composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_own' } })
        composioHolds('ca_own', composioUserId('agent-own'))

        await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

        expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', { userId: composioUserId('agent-own'), connectedAccountId: 'ca_own' }, { to: 'a@b.c' })
    })

    it('is the one a Vault entry acts through', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(vaultEntry({ composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_vault' } }) as never)
        composioHolds('ca_vault', composioVaultOwnUserId(WORKSPACE_ID, 'item-1'))

        await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())

        expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', { userId: composioVaultOwnUserId(WORKSPACE_ID, 'item-1'), connectedAccountId: 'ca_vault' }, { to: 'a@b.c' })
    })

})

describe('a Composio account its sign-in never pinned', () => {
    // The registry is a file of the coworker's own folder: an entry marked active by hand, or connected
    // before sign-ins recorded their account, never acts through whatever Composio holds for the user.
    it('is never acted through by an active entry that names no account', async () => {
        coworkerEntry({ status: 'active' })

        const error = await errorOf(await POST(request(toolCall('GMAIL_SEND_EMAIL')), context()))

        expect(executeTool).not.toHaveBeenCalled()
        expect(getConnectedAccount).not.toHaveBeenCalled()
        expect(error).toMatch(/^Gmail's connection expired or was revoked\./)
        expect(upsertRegistryEntry).toHaveBeenCalledWith(conn, 'engine-own', 'gmail', expect.objectContaining({ status: 'needs_auth' }))
    })

    it('is never acted through by an active Vault entry that names no account', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(vaultEntry({ status: 'active' }) as never)

        const error = await errorOf(await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context()))

        expect(executeTool).not.toHaveBeenCalled()
        expect(error).toMatch(/^Gmail's connection expired or was revoked\./)
        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-1', { status: 'needs_auth' })
    })
})

describe('an entry the Vault lends, called without the header the engine sets', () => {
    it('stays signed in for every coworker, since the call does not act as its account (RER-1914)', async () => {
        coworkerEntry({ vaultItemId: 'item-1', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_shared' } })
        composioHolds('ca_shared', composioVaultOwnUserId(WORKSPACE_ID, 'item-1'))

        const error = await errorOf(await POST(request(toolCall('GMAIL_SEND_EMAIL')), context()))

        expect(executeTool).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
        expect(error).toMatch(/^Gmail is connected through the workspace's Vault/)
        expect(error).not.toContain('suggest_service')
    })

    it("still acts through the coworker's own account an entry was migrated with", async () => {
        coworkerEntry({ vaultItemId: 'item-1', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_migrated' } })
        composioHolds('ca_migrated', composioUserId('agent-own'))

        await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

        expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', { userId: composioUserId('agent-own'), connectedAccountId: 'ca_migrated' }, { to: 'a@b.c' })
    })
})

describe('the project of a pinned account', () => {
    it('is asked of Composio once for successive calls', async () => {
        coworkerEntry({ composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_twice' } })
        composioHolds('ca_twice', composioUserId('agent-own'))

        await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())
        await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

        expect(executeTool).toHaveBeenCalledTimes(2)
        expect(getConnectedAccount).toHaveBeenCalledTimes(1)
    })
})
