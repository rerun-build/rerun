import type { VaultItemSummary } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { legacyPermissions } from '@/lib/auth/role-permissions'

import { NoEngineError } from './no-engine-error'

const mocks = vi.hoisted(() => ({
    listVault: vi.fn(),
    attachVaultEntry: vi.fn(),
    detachVaultEntry: vi.fn(),
    shareVaultEntry: vi.fn(),
    renameVaultEntry: vi.fn(),
    setVaultEntryAskBeforeWriting: vi.fn(),
    deleteVaultEntry: vi.fn(),
    vaultPaidAccounts: vi.fn(),
    attachVaultPaidAccount: vi.fn(),
    detachVaultPaidAccount: vi.fn(),
    setPaidAccountAskBeforePosting: vi.fn(),
    dispatchShareTool: vi.fn(),
    addVaultService: vi.fn(),
    addVaultMcp: vi.fn(),
    moveVariablesToVault: vi.fn(),
}))

class VaultUnavailableError extends Error {}
class VaultConflictError extends Error {
    constructor(
        message: string,
        readonly conflicts: Array<{ agentId: string; itemId: string; kind: string; name: string }>,
    ) {
        super(message)
    }
}

vi.mock('./vault.service', () => ({
    canManageShared: (actor: Actor) => actor.kind === 'workspace' || (actor.permissions ?? legacyPermissions(actor.role)).has('apps.manageShared'),
    listVault: mocks.listVault,
    attachVaultEntry: mocks.attachVaultEntry,
    detachVaultEntry: mocks.detachVaultEntry,
    shareVaultEntry: mocks.shareVaultEntry,
    renameVaultEntry: mocks.renameVaultEntry,
    setVaultEntryAskBeforeWriting: mocks.setVaultEntryAskBeforeWriting,
    deleteVaultEntry: mocks.deleteVaultEntry,
    VaultConflictError,
    VaultUnavailableError,
}))
vi.mock('./vault-apps.service', () => ({
    vaultPaidAccounts: mocks.vaultPaidAccounts,
    attachVaultPaidAccount: mocks.attachVaultPaidAccount,
    detachVaultPaidAccount: mocks.detachVaultPaidAccount,
    setPaidAccountAskBeforePosting: mocks.setPaidAccountAskBeforePosting,
}))
vi.mock('./vault-install.service', () => ({ addVaultService: mocks.addVaultService, addVaultMcp: mocks.addVaultMcp, moveVariablesToVault: mocks.moveVariablesToVault }))
vi.mock('./workspace-engine.service', () => import('./no-engine-error'))
vi.mock('./mcp-shares.service', () => ({ dispatchShareTool: mocks.dispatchShareTool }))

const { dispatchVaultTool, moveVariableToVault } = await import('./mcp-vault.service')

const ADMIN: Actor = { kind: 'user', userId: 'admin-1', workspaceId: 7, role: 'admin', boxScope: 'all' }
const SCOUT = { id: 'agent-scout', engineAgentId: 'engine-scout', name: 'Scout', spaceId: 'space-1' }
const CLOSER = { id: 'agent-closer', engineAgentId: 'engine-closer', name: 'Closer', spaceId: 'space-1' }

function item(overrides: Partial<VaultItemSummary> = {}): VaultItemSummary {
    return {
        id: 'item-gmail',
        kind: 'service',
        slug: 'gmail',
        name: 'Gmail',
        label: 'sales@acme.test',
        status: 'active',
        authMethodId: 'oauth',
        config: { region: 'eu' },
        mcpServers: [{ name: 'gmail', url: 'https://mcp.gmail.test' }],
        skills: [],
        oauth: { serverName: 'gmail', url: 'https://mcp.gmail.test' },
        composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_secret', userId: 'composio-user' },
        agentIds: ['engine-scout'],
        sharedWithAll: false,
        createdBy: 'admin-1',
        createdAt: '2026-11-10',
        updatedAt: '2026-11-10',
        envKeys: ['GMAIL_TOKEN'],
        tokens: ['gmail'],
        ...overrides,
    } as VaultItemSummary
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.listVault.mockResolvedValue({
        entries: [{ ...item(), coworkers: [SCOUT], hiddenCoworkers: 1, canChange: true }],
        coworkers: [
            { ...SCOUT, canManage: true },
            { ...CLOSER, canManage: false },
        ],
        canAdd: true,
        isAdmin: true,
    })
    mocks.vaultPaidAccounts.mockResolvedValue([
        { slug: 'linkedin', name: 'LinkedIn Pro', serviceSlug: 'linkedin-pro', connectionId: 'conn-1', label: 'Jane', status: 'connected', agentIds: ['agent-closer'], hiddenAgents: 0 },
    ])
})

describe('list_vault', () => {
    it('names each entry, its state and who holds it, and nothing it stores', async () => {
        const out = (await dispatchVaultTool(ADMIN, 'list_vault', {})) as Record<string, unknown>

        expect(mocks.listVault).toHaveBeenCalledWith(ADMIN)
        expect(out).toEqual({
            available: true,
            entries: [{ id: 'item-gmail', name: 'Gmail', kind: 'service', slug: 'gmail', account: 'sales@acme.test', status: 'active', askBeforeWriting: false, sharedWithAll: false, coworkers: [{ id: 'agent-scout', name: 'Scout' }], hiddenCoworkers: 1, canChange: true }],
            paidAccounts: [{ id: 'conn-1', slug: 'linkedin', name: 'LinkedIn Pro', account: 'Jane', status: 'connected', coworkers: [{ id: 'agent-closer', name: 'Closer' }] }],
            coworkers: [
                { id: 'agent-scout', name: 'Scout', canManage: true },
                { id: 'agent-closer', name: 'Closer', canManage: false },
            ],
            canAdd: true,
            isAdmin: true,
        })
        const text = JSON.stringify(out)
        for (const stored of ['GMAIL_TOKEN', 'ca_secret', 'composio-user', 'mcp.gmail.test', 'region', 'engine-scout', 'admin-1']) expect(text).not.toContain(stored)
    })

    // The Chief of Staff names it in request_mcp_sign_in (RER-1954).
    it('gives the exact server name of a custom MCP server that signs in through the browser, and of no other entry', async () => {
        const roma = item({ id: 'item-roma', kind: 'mcp', slug: undefined, name: 'Roma docs', label: undefined, status: 'needs_auth', oauth: { serverName: 'roma', url: 'https://roma.test/mcp' } })
        const keyed = item({ id: 'item-keyed', kind: 'mcp', slug: undefined, name: 'Keyed', label: undefined, oauth: undefined })
        mocks.listVault.mockResolvedValue({ entries: [roma, keyed, item()].map(entry => ({ ...entry, coworkers: [], hiddenCoworkers: 0, canChange: true })), coworkers: [], canAdd: true, isAdmin: true })

        const out = (await dispatchVaultTool(ADMIN, 'list_vault', {})) as { entries: Array<{ id: string; server?: string }> }

        expect(out.entries.map(entry => [entry.id, entry.server])).toEqual([['item-roma', 'roma'], ['item-keyed', undefined], ['item-gmail', undefined]])
        expect(JSON.stringify(out)).not.toContain('roma.test')
    })

    it('tells a key that acts as the workspace, an admin, that it may change every entry', async () => {
        mocks.listVault.mockResolvedValue({ entries: [{ ...item(), coworkers: [SCOUT], hiddenCoworkers: 0, canChange: false }], coworkers: [{ ...SCOUT, canManage: true }], canAdd: true, isAdmin: true })

        const out = (await dispatchVaultTool({ kind: 'workspace', workspaceId: 7 }, 'list_vault', {})) as { entries: Array<{ canChange: boolean }> }

        expect(out.entries[0].canChange).toBe(true)
    })

    it('answers that there is no Vault on a machine without one, or without a machine', async () => {
        mocks.listVault.mockRejectedValueOnce(new VaultUnavailableError())
        await expect(dispatchVaultTool(ADMIN, 'list_vault', {})).resolves.toMatchObject({ available: false })

        mocks.listVault.mockRejectedValueOnce(new NoEngineError())
        await expect(dispatchVaultTool(ADMIN, 'list_vault', {})).resolves.toMatchObject({ available: false })
    })

    it('lets any other failure through', async () => {
        mocks.listVault.mockRejectedValueOnce(new Error('engine down'))
        await expect(dispatchVaultTool(ADMIN, 'list_vault', {})).rejects.toThrow('engine down')
    })
})

function shareGmailWithEveryone() {
    mocks.listVault.mockResolvedValue({ entries: [{ ...item({ sharedWithAll: true }), coworkers: [SCOUT], hiddenCoworkers: 0, canChange: true }], coworkers: [{ ...SCOUT, canManage: true }], canAdd: true, isAdmin: true })
}

describe('attach_vault_entry and detach_vault_entry', () => {
    it('lend a Vault entry through the Vault and answer with the entry as list_vault shows it', async () => {
        const out = await dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-closer' })

        expect(mocks.attachVaultEntry).toHaveBeenCalledWith('item-gmail', 'agent-closer', ADMIN)
        expect(mocks.attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(out).toMatchObject({ id: 'item-gmail', name: 'Gmail', coworkers: [{ id: 'agent-scout', name: 'Scout' }] })

        await dispatchVaultTool(ADMIN, 'detach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-scout' })
        expect(mocks.detachVaultEntry).toHaveBeenCalledWith('item-gmail', 'agent-scout', ADMIN)
    })

    it('lend a paid account through the paid apps, by the id list_vault gave it', async () => {
        const out = await dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'conn-1', agentId: 'agent-scout' })

        expect(mocks.attachVaultPaidAccount).toHaveBeenCalledWith('linkedin', 'conn-1', 'agent-scout', ADMIN)
        expect(mocks.attachVaultEntry).not.toHaveBeenCalled()
        expect(out).toMatchObject({ id: 'conn-1', slug: 'linkedin' })

        await dispatchVaultTool(ADMIN, 'detach_vault_entry', { entryId: 'conn-1', agentId: 'agent-closer' })
        expect(mocks.detachVaultPaidAccount).toHaveBeenCalledWith('linkedin', 'conn-1', 'agent-closer', ADMIN)
        expect(mocks.detachVaultEntry).not.toHaveBeenCalled()
    })

    it('refuse to take back from one coworker an entry every coworker gets, which the box would keep handing it', async () => {
        shareGmailWithEveryone()

        await expect(dispatchVaultTool(ADMIN, 'detach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-scout' })).rejects.toThrow('share_vault_entry')
        expect(mocks.detachVaultEntry).not.toHaveBeenCalled()
    })

    it('let the refusals of the Vault through, a clash or a Box the key does not manage', async () => {
        mocks.attachVaultEntry.mockRejectedValueOnce(new Error('Closer already gets GMAIL_TOKEN from another Vault entry'))

        await expect(dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-closer' })).rejects.toThrow('another Vault entry')
    })

    it('name the entry a clash comes from, which the Vault only names by its variable', async () => {
        mocks.listVault.mockResolvedValue({
            entries: [
                { ...item(), coworkers: [SCOUT], hiddenCoworkers: 0, canChange: true },
                { ...item({ id: 'item-gmail-support', label: 'support@acme.test' }), name: 'Gmail support', coworkers: [CLOSER], hiddenCoworkers: 0, canChange: true },
            ],
            coworkers: [{ ...CLOSER, canManage: true }],
            canAdd: true,
            isAdmin: true,
        })
        const clash = () => new VaultConflictError('Closer already gets GMAIL_TOKEN from another Vault entry', [{ agentId: 'engine-closer', itemId: 'item-gmail-support', kind: 'env', name: 'GMAIL_TOKEN' }])

        mocks.attachVaultEntry.mockRejectedValueOnce(clash())
        await expect(dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-closer' })).rejects.toThrow('Closer already gets GMAIL_TOKEN from another Vault entry: "Gmail support" (entryId item-gmail-support).')

        mocks.shareVaultEntry.mockRejectedValueOnce(clash())
        await expect(dispatchVaultTool(ADMIN, 'share_vault_entry', { entryId: 'item-gmail', sharedWithAll: true })).rejects.toThrow('"Gmail support" (entryId item-gmail-support)')
    })

    it('leave the clash as the Vault words it when the key cannot see the entry it comes from', async () => {
        mocks.attachVaultEntry.mockRejectedValueOnce(new VaultConflictError('A coworker already gets GMAIL_TOKEN from another Vault entry', [{ agentId: 'engine-other', itemId: 'item-unknown', kind: 'env', name: 'GMAIL_TOKEN' }]))

        await expect(dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'item-gmail', agentId: 'agent-closer' })).rejects.toThrow(/^A coworker already gets GMAIL_TOKEN from another Vault entry$/)
    })

    it('ask for both ids', async () => {
        await expect(dispatchVaultTool(ADMIN, 'attach_vault_entry', { entryId: 'item-gmail' })).rejects.toThrow('agentId')
        await expect(dispatchVaultTool(ADMIN, 'detach_vault_entry', { agentId: 'agent-scout' })).rejects.toThrow('entryId')
    })
})

describe('share_vault_entry', () => {
    it('shares an entry with every coworker through the Vault', async () => {
        shareGmailWithEveryone()

        const out = await dispatchVaultTool(ADMIN, 'share_vault_entry', { entryId: 'item-gmail', sharedWithAll: true })

        expect(mocks.shareVaultEntry).toHaveBeenCalledWith('item-gmail', true, ADMIN)
        expect(out).toMatchObject({ id: 'item-gmail', sharedWithAll: true })
    })

    it('refuses a paid account, lent coworker by coworker, and a missing flag', async () => {
        await expect(dispatchVaultTool(ADMIN, 'share_vault_entry', { entryId: 'conn-1', sharedWithAll: true })).rejects.toThrow('coworker by coworker')
        await expect(dispatchVaultTool(ADMIN, 'share_vault_entry', { entryId: 'item-gmail' })).rejects.toThrow('sharedWithAll')
        expect(mocks.shareVaultEntry).not.toHaveBeenCalled()
    })

    it('lets the admin-only refusal of the Vault through', async () => {
        mocks.shareVaultEntry.mockRejectedValueOnce(new Error('Only an admin can do this'))

        await expect(dispatchVaultTool(ADMIN, 'share_vault_entry', { entryId: 'item-gmail', sharedWithAll: true })).rejects.toThrow('Only an admin')
    })
})

describe('rename_vault_entry', () => {
    it('names an account and gives it back the name of its sign-in with null', async () => {
        await dispatchVaultTool(ADMIN, 'rename_vault_entry', { entryId: 'item-gmail', name: 'Sales inbox' })
        await dispatchVaultTool(ADMIN, 'rename_vault_entry', { entryId: 'item-gmail', name: null })

        expect(mocks.renameVaultEntry).toHaveBeenNthCalledWith(1, 'item-gmail', 'Sales inbox', ADMIN)
        expect(mocks.renameVaultEntry).toHaveBeenNthCalledWith(2, 'item-gmail', null, ADMIN)
    })

    it('hands a secret to the service, which keeps its values and its coworkers', async () => {
        await dispatchVaultTool(ADMIN, 'rename_vault_entry', { entryId: 'item-secret', name: 'Amazon seller B' })
        expect(mocks.renameVaultEntry).toHaveBeenCalledExactlyOnceWith('item-secret', 'Amazon seller B', ADMIN)
    })

    it('refuses a paid account and a name that is no string', async () => {
        await expect(dispatchVaultTool(ADMIN, 'rename_vault_entry', { entryId: 'conn-1', name: 'Mine' })).rejects.toThrow('paid app account')
        await expect(dispatchVaultTool(ADMIN, 'rename_vault_entry', { entryId: 'item-gmail', name: 42 })).rejects.toThrow('name')
        expect(mocks.renameVaultEntry).not.toHaveBeenCalled()
    })
})

describe('set_vault_entry_approval', () => {
    it('switches Ask before posting and answers with the entry as list_vault shows it', async () => {
        mocks.listVault.mockResolvedValue({ entries: [{ ...item({ mcpServers: [{ name: 'gmail', url: 'https://mcp.gmail.test', args: [], env: {}, headers: {}, askBeforeWriting: true }] }), coworkers: [SCOUT], hiddenCoworkers: 0, canChange: true }], coworkers: [], canAdd: true, isAdmin: true })

        const out = await dispatchVaultTool(ADMIN, 'set_vault_entry_approval', { entryId: 'item-gmail', askBeforeWriting: true })

        expect(mocks.setVaultEntryAskBeforeWriting).toHaveBeenCalledExactlyOnceWith('item-gmail', true, ADMIN)
        expect(out).toMatchObject({ id: 'item-gmail', askBeforeWriting: true })
    })

    it('says nothing of the setting on an entry without an MCP server', async () => {
        mocks.listVault.mockResolvedValue({ entries: [{ ...item({ kind: 'secret', slug: undefined, mcpServers: [] }), coworkers: [], hiddenCoworkers: 0, canChange: true }], coworkers: [], canAdd: true, isAdmin: true })
        const out = (await dispatchVaultTool(ADMIN, 'list_vault', {})) as { entries: object[] }
        expect(out.entries[0]).not.toHaveProperty('askBeforeWriting')
    })

    it('switches it on a paid account, through the account itself', async () => {
        await dispatchVaultTool(ADMIN, 'set_vault_entry_approval', { entryId: 'conn-1', askBeforeWriting: true })
        expect(mocks.setPaidAccountAskBeforePosting).toHaveBeenCalledExactlyOnceWith('conn-1', true, ADMIN)
        expect(mocks.setVaultEntryAskBeforeWriting).not.toHaveBeenCalled()
    })

    it('refuses a value that is no boolean', async () => {
        await expect(dispatchVaultTool(ADMIN, 'set_vault_entry_approval', { entryId: 'item-gmail', askBeforeWriting: 'yes' })).rejects.toThrow('askBeforeWriting')
        expect(mocks.setVaultEntryAskBeforeWriting).not.toHaveBeenCalled()
    })
})

describe('delete_vault_entry', () => {
    it('deletes an entry once confirmed and names the coworkers that lost it', async () => {
        mocks.deleteVaultEntry.mockResolvedValue({ detached: [SCOUT] })

        await expect(dispatchVaultTool(ADMIN, 'delete_vault_entry', { entryId: 'item-gmail', confirm: true })).resolves.toEqual({ deleted: true, detached: [{ id: 'agent-scout', name: 'Scout' }] })
        expect(mocks.deleteVaultEntry).toHaveBeenCalledWith('item-gmail', ADMIN)
    })

    it('asks for confirm: true first', async () => {
        await expect(dispatchVaultTool(ADMIN, 'delete_vault_entry', { entryId: 'item-gmail' })).rejects.toThrow('confirm: true')
        expect(mocks.deleteVaultEntry).not.toHaveBeenCalled()
    })

    it('leaves a paid account, which has its own subscription, to the app', async () => {
        await expect(dispatchVaultTool(ADMIN, 'delete_vault_entry', { entryId: 'conn-1', confirm: true })).rejects.toThrow('subscription')
        expect(mocks.deleteVaultEntry).not.toHaveBeenCalled()
    })

    it('lets the admin-only refusal of the Vault through', async () => {
        mocks.deleteVaultEntry.mockRejectedValueOnce(new Error('Only an admin can do this'))

        await expect(dispatchVaultTool(ADMIN, 'delete_vault_entry', { entryId: 'item-gmail', confirm: true })).rejects.toThrow('Only an admin')
    })
})

describe('dispatchVaultTool', () => {
    it('hands every other name to the sharing tools', async () => {
        mocks.dispatchShareTool.mockResolvedValue({ shares: [] })

        await expect(dispatchVaultTool(ADMIN, 'list_agent_shares', {})).resolves.toEqual({ shares: [] })
        expect(mocks.dispatchShareTool).toHaveBeenCalledWith(ADMIN, 'list_agent_shares', {})
    })
})

describe('add_vault_entry', () => {
    const MEMBER: Actor = { kind: 'user', userId: 'member-1', workspaceId: 7, role: 'member', boxScope: 'all' }

    beforeEach(() => {
        mocks.addVaultService.mockResolvedValue({ status: 'needs_auth', item: { id: 'item-gmail' } })
        mocks.addVaultMcp.mockResolvedValue({ id: 'item-gmail' })
    })

    it('adds an app with no value, lent to the coworkers named, and answers the entry as list_vault shows it', async () => {
        await expect(dispatchVaultTool(MEMBER, 'add_vault_entry', { kind: 'app', slug: 'gmail', agentIds: ['agent-scout'] })).resolves.toMatchObject({ id: 'item-gmail', name: 'Gmail', coworkers: [{ id: 'agent-scout', name: 'Scout' }] })
        expect(mocks.addVaultService).toHaveBeenCalledWith({ slug: 'gmail', agentIds: ['agent-scout'] }, MEMBER)
        expect(mocks.shareVaultEntry).not.toHaveBeenCalled()
    })

    it('adds a custom MCP server and shares it with every coworker when asked', async () => {
        await dispatchVaultTool(ADMIN, 'add_vault_entry', { kind: 'mcp', name: 'Company docs', url: 'https://docs.acme.test/mcp', sharedWithAll: true })
        expect(mocks.addVaultMcp).toHaveBeenCalledWith({ name: 'Company docs', url: 'https://docs.acme.test/mcp', command: undefined, args: [], agentIds: [], sharedWithAll: true }, ADMIN)
        expect(mocks.shareVaultEntry).not.toHaveBeenCalled()
    })

    it('shares an app with every coworker when asked', async () => {
        await dispatchVaultTool(ADMIN, 'add_vault_entry', { kind: 'app', slug: 'gmail', sharedWithAll: true })
        expect(mocks.shareVaultEntry).toHaveBeenCalledWith('item-gmail', true, ADMIN)
    })

    it('refuses to give an entry to every coworker for a member, whose role cannot manage the shared apps, before adding it', async () => {
        await expect(dispatchVaultTool(MEMBER, 'add_vault_entry', { kind: 'mcp', name: 'Company docs', url: 'https://docs.acme.test/mcp', sharedWithAll: true })).rejects.toThrow('Their role does not let them give an entry to every coworker')
        expect(mocks.addVaultMcp).not.toHaveBeenCalled()
        expect(mocks.shareVaultEntry).not.toHaveBeenCalled()
    })

    it('refuses a kind it does not know and an app without its slug', async () => {
        await expect(dispatchVaultTool(ADMIN, 'add_vault_entry', { kind: 'secret' })).rejects.toThrow('kind')
        await expect(dispatchVaultTool(ADMIN, 'add_vault_entry', { kind: 'app' })).rejects.toThrow('slug')
        expect(mocks.addVaultService).not.toHaveBeenCalled()
    })
})

describe('move_variable_to_vault', () => {
    const MEMBER: Actor = { kind: 'user', userId: 'member-1', workspaceId: 7, role: 'member', boxScope: 'all' }

    beforeEach(() => {
        mocks.moveVariablesToVault.mockReset()
        mocks.moveVariablesToVault.mockResolvedValue({ id: 'item-gmail' })
    })

    it('names the variables, never a value, and answers the entry as list_vault shows it', async () => {
        await expect(moveVariableToVault(MEMBER, { keys: ['SERPER_API_KEY'], name: 'Serper', agentIds: ['agent-scout'] })).resolves.toMatchObject({ id: 'item-gmail', coworkers: [{ id: 'agent-scout', name: 'Scout' }] })
        expect(mocks.moveVariablesToVault).toHaveBeenCalledWith({ keys: ['SERPER_API_KEY'], fromAgentId: undefined, name: 'Serper', agentIds: ['agent-scout'], sharedWithAll: false }, MEMBER)
    })

    it('takes the variables of a coworker named as their source', async () => {
        await moveVariableToVault(ADMIN, { keys: ['A_KEY'], fromAgentId: 'agent-closer', name: 'A', sharedWithAll: true })
        expect(mocks.moveVariablesToVault).toHaveBeenCalledWith({ keys: ['A_KEY'], fromAgentId: 'agent-closer', name: 'A', agentIds: [], sharedWithAll: true }, ADMIN)
    })

    it('refuses no variable, no name, and every coworker for a member, before moving anything', async () => {
        await expect(moveVariableToVault(ADMIN, { keys: [], name: 'A' })).rejects.toThrow('keys')
        await expect(moveVariableToVault(ADMIN, { keys: ['A_KEY'] })).rejects.toThrow('name')
        await expect(moveVariableToVault(MEMBER, { keys: ['A_KEY'], name: 'A', sharedWithAll: true })).rejects.toThrow('Their role does not let them give an entry to every coworker')
        expect(mocks.moveVariablesToVault).not.toHaveBeenCalled()
    })
})
