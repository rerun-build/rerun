// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { context, FOREIGN_COWORKER, request, resetComposioRoute, toolCall, WORKSPACE_ID } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { composioUserId, composioVaultOwnUserId, deleteConnectedAccount, executeTool, getAuthConfigScopes, getConnectedAccount } from '@/lib/composio/client'
import { readRegistry, type RegistryEntry, upsertRegistryEntry } from '@/lib/services/registry'
import type { EngineConnection } from '@/lib/engine/types'
import { POST } from './route'
import { getVaultItem, patchVaultItem } from '@/lib/engine/vault-client'
import { alertLostVaultEntry } from '@/app/api/_services/vault-alert.service'

beforeEach(() => {
    resetComposioRoute()
})

describe('POST /api/mcp/composio/[slug]: a connection missing a permission', () => {
    // What Composio answered for the Google Slides connection of RER-528, granted the email only.
    const SCOPE_INSUFFICIENT = JSON.stringify({
        error: {
            code: 403,
            message: 'Request had insufficient authentication scopes.',
            status: 'PERMISSION_DENIED',
            details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT', domain: 'googleapis.com', metadata: { method: 'google.apps.slides.v1.PresentationsService.GetPresentation', service: 'slides.googleapis.com' } }],
        },
    })
    const REQUESTED = ['https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/userinfo.email']
    const optional = (tool: string) => `Gmail is connected without the permission ${tool} needs, and that permission is optional. Do the task another way, and never ask the user to reconnect for it.`
    const conn: EngineConnection = { baseUrl: 'https://box.test', apiKey: 'k' }
    const entry: RegistryEntry = { config: {}, mcpServers: ['gmail'], envKeys: [], skills: [], installedAt: '2026-11-30T06:33:09Z', status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_partial', accountLabel: 'me@x.com' } }
    const vaultEntry = { id: 'item-1', kind: 'service', slug: 'gmail', name: 'Gmail', status: 'active', agentIds: ['engine-own'], sharedWithAll: false, composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_vault_partial' }, config: {}, mcpServers: [], skills: [], envKeys: [], tokens: [], createdBy: null, createdAt: '', updatedAt: '' }

    function account(id: string, userId: string, grantedScopes: string[]) {
        vi.mocked(getConnectedAccount).mockResolvedValue({ id, userId, authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail', grantedScopes })
    }

    async function errorText(response: Response): Promise<string> {
        const body = await response.json()
        expect(body.result.isError).toBe(true)
        return JSON.parse(body.result.content[0].text).error
    }

    beforeEach(() => {
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: entry } })
        vi.mocked(getAuthConfigScopes).mockResolvedValue(REQUESTED)
        vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: SCOPE_INSUFFICIENT })
    })

    it("sends the coworker's app back to Connect, deletes the partial account and tells the agent to have every box ticked", async () => {
        account('ca_partial', composioUserId('agent-own'), ['https://www.googleapis.com/auth/userinfo.email', 'openid'])

        const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

        expect(text).toBe('Gmail is connected without every permission it needs. Call suggest_service with slug "gmail" so the user gets a Connect card, tell them to tick every box on Google\'s screen, then end your turn.')
        expect(getConnectedAccount).toHaveBeenCalledWith('rerun', 'ca_partial')
        expect(deleteConnectedAccount).toHaveBeenCalledWith('rerun', 'ca_partial')
        expect(upsertRegistryEntry).toHaveBeenCalledWith(conn, 'engine-own', 'gmail', { ...entry, status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' } })
    })

    it('still sends the app back to Connect when Composio cannot delete the partial account', async () => {
        account('ca_partial', composioUserId('agent-own'), ['openid'])
        vi.mocked(deleteConnectedAccount).mockRejectedValueOnce(new Error('Composio down'))

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toMatch(/^Gmail is connected without every permission it needs\./)
        expect(upsertRegistryEntry).toHaveBeenCalledWith(conn, 'engine-own', 'gmail', expect.objectContaining({ status: 'needs_auth' }))
    })

    it('sends a Vault entry back to its sign-in, without deleting its account before the reconnect', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(vaultEntry as never)
        account('ca_vault_partial', composioVaultOwnUserId(WORKSPACE_ID, 'item-1'), ['openid'])

        const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS'), { 'x-rerun-vault-item': 'item-1' }), context()))

        expect(text).toMatch(/^Gmail is connected without every permission it needs\./)
        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-1', { status: 'needs_auth' })
        expect(alertLostVaultEntry).toHaveBeenCalledWith(WORKSPACE_ID, 'item-1')
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('keeps telling every caller of a Vault entry already sent back to its sign-in, without flagging it again', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ ...vaultEntry, status: 'needs_auth' } as never)
        account('ca_vault_partial', composioVaultOwnUserId(WORKSPACE_ID, 'item-1'), ['openid'])

        const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS'), { 'x-rerun-vault-item': 'item-1' }), context()))

        expect(text).toMatch(/^Gmail is connected without every permission it needs\./)
        expect(patchVaultItem).not.toHaveBeenCalled()
        expect(alertLostVaultEntry).not.toHaveBeenCalled()
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    describe('a Vault entry migrated from the coworker, called without the header the engine sets (RER-1914)', () => {
        beforeEach(() => {
            vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: { ...entry, vaultItemId: 'item-1', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_migrated' } } } })
        })

        it('keeps its account and its sign-in for the coworkers sharing it', async () => {
            account('ca_migrated', composioUserId('agent-own'), ['openid'])

            expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(SCOPE_INSUFFICIENT)
            expect(deleteConnectedAccount).not.toHaveBeenCalled()
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })

        it('still tells the agent to do without an optional permission', async () => {
            account('ca_migrated', composioUserId('agent-own'), [...REQUESTED, 'openid'])

            expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(optional('GMAIL_LIST_THREADS'))
            expect(deleteConnectedAccount).not.toHaveBeenCalled()
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })
    })

    it('never judges an account of another app the registry names', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue({ id: 'ca_partial', userId: composioUserId('agent-own'), authConfigId: 'ac_drive', status: 'ACTIVE', toolkit: 'googledrive', grantedScopes: ['openid'] })

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(SCOPE_INSUFFICIENT)
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('tells the agent to do without a permission the app never asks for, and changes nothing', async () => {
        account('ca_partial', composioUserId('agent-own'), [...REQUESTED, 'openid'])

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(optional('GMAIL_LIST_THREADS'))
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    // RER-1395: the contacts are a box a Gmail user may leave unticked, so their search is the only thing lost.
    it('keeps a Gmail account connected without the contacts and tells the agent to do without them', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(['https://mail.google.com/', 'https://www.googleapis.com/auth/contacts.readonly', 'https://www.googleapis.com/auth/userinfo.email'])
        account('ca_partial', composioUserId('agent-own'), ['https://mail.google.com/', 'https://www.googleapis.com/auth/userinfo.email', 'openid'])

        expect(await errorText(await POST(request(toolCall('GMAIL_SEARCH_PEOPLE')), context()))).toBe(optional('GMAIL_SEARCH_PEOPLE'))
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('never acts through, nor deletes, an account the registry names for another user', async () => {
        vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: { ...entry, composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_foreign' } } } })
        account('ca_foreign', composioUserId(FOREIGN_COWORKER), ['openid'])

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toMatch(/^Gmail's connection expired or was revoked\./)
        expect(executeTool).not.toHaveBeenCalled()
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    // Two calls in one turn: the first sent the entry back to Connect and dropped its account.
    it('acts through no account for an entry a parallel call already sent back to Connect', async () => {
        vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: { ...entry, status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' } } } })

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toMatch(/^Gmail is not connected yet\./)
        expect(executeTool).not.toHaveBeenCalled()
        expect(getConnectedAccount).not.toHaveBeenCalled()
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('passes the error on when Composio cannot read the account', async () => {
        vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: { ...entry, composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_unreadable' } } } })
        vi.mocked(getConnectedAccount).mockResolvedValueOnce({ id: 'ca_unreadable', userId: composioUserId('agent-own'), authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail' }).mockRejectedValue(new Error('Composio down'))

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(SCOPE_INSUFFICIENT)
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })

    it('passes the error on when Composio does not report what the account was granted', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue({ id: 'ca_partial', userId: composioUserId('agent-own'), authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail' })

        expect(await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))).toBe(SCOPE_INSUFFICIENT)
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
        expect(upsertRegistryEntry).not.toHaveBeenCalled()
    })
})
