import { mobileApi, type VaultEntryView, type VaultItemSummary } from '@rerun/contracts'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessDeniedError } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase } from '@/test/supabase-fake'

// The workspace's Vault as the phone's "Vault and connectors" reads and changes it.
const vault = vi.hoisted(() => ({ listVault: vi.fn(), deleteVaultEntry: vi.fn(), shareVaultEntry: vi.fn(), setVaultEntryCoworkers: vi.fn(), setVaultEntryAskBeforeWriting: vi.fn(), renameVaultEntry: vi.fn() }))
const install = vi.hoisted(() => ({ vaultCatalog: vi.fn(), addVaultService: vi.fn(), reconfigureVaultService: vi.fn(), replaceSecretValues: vi.fn() }))
const connect = vi.hoisted(() => ({ startVaultSignIn: vi.fn(), claimVaultSignIn: vi.fn() }))
const services = vi.hoisted(() => ({ getCatalogCopy: vi.fn() }))
const drive = vi.hoisted(() => ({ browseVaultDriveFolders: vi.fn(), setVaultDriveScope: vi.fn() }))
const db = vi.hoisted(() => ({ client: null as unknown }))
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_services/vault.service', () => vault)
vi.mock('@/app/api/_services/vault-install.service', () => install)
vi.mock('@/app/api/_services/vault-connect.service', () => connect)
vi.mock('@/app/api/_services/catalog-copy.service', () => services)
vi.mock('@/app/api/_services/vault-drive-scope.service', () => drive)
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => db.client }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))

const BOX = '0e3c5a2f-6a41-4f1e-8d2b-7c9e1a5b3d40'
const SOCIALS = '5b0f8f7e-3c1d-4b8a-9f62-0d7c1e4a2b91'
const GMAIL = 'vlt_01JD8Q2W4X'
const STRIPE = 'vlt_01JD8Q2W5Y'
const NOTION = 'vlt_01JD8Q2W6Z'

const entry = (over: Partial<VaultEntryView>): VaultEntryView =>
    ({ id: GMAIL, kind: 'service', slug: 'gmail', name: 'Gmail', status: 'active', agentIds: [], sharedWithAll: false, tokens: [], envKeys: [], mcpServers: [], coworkers: [], hiddenCoworkers: 0, canChange: true, ...over }) as VaultEntryView

beforeEach(() => {
    vi.clearAllMocks()
    db.client = fakeSupabase(table => {
        if (table === 'services') return { data: [{ slug: 'gmail', icon: '/services/gmail.svg' }, { slug: 'stripe', icon: '/services/stripe.svg' }] }
        if (table === 'spaces') return { data: [{ id: BOX, name: 'Growth' }] }
        return undefined
    }).client
    services.getCatalogCopy.mockResolvedValue(new Map())
    state.ctx = contractContext(fakeSupabase(), { role: 'member' })
})

describe("the workspace's Vault", () => {
    // The catalog route's first import takes past 5 s on a loaded machine: paid once, before the clocks run.
    beforeAll(() => import('@/app/api/v1/vault/catalog/route'), 60_000)

    it('lists every entry with its state, its icon and who holds it', async () => {
        vault.listVault.mockResolvedValue({
            entries: [
                entry({ label: 'theo@rerun.build', sharedWithAll: true }),
                entry({ id: STRIPE, slug: 'stripe', name: 'Stripe', status: 'needs_auth', oauth: { serverName: 'stripe', url: 'https://mcp.stripe.com' }, tokens: ['stripe'], coworkers: [{ id: SOCIALS, engineAgentId: 'eng-socials', name: 'Rerun Socials', spaceId: BOX }] }),
                entry({ id: NOTION, slug: 'notion', name: 'Notion', status: 'needs_auth', oauth: { serverName: 'notion', url: 'https://mcp.notion.com/mcp' }, tokens: [] }),
                entry({ id: 'vlt_key', kind: 'secret', slug: null, name: 'OpenAI key', envKeys: ['OPENAI_API_KEY'] }),
                entry({ id: 'vlt_login', kind: 'secret', slug: null, name: 'Portal', label: 'ops@acme.test', login: { site: 'portal.test', passwordVar: 'LOGIN_PORTAL_TEST_PASSWORD' }, envKeys: ['LOGIN_PORTAL_TEST_PASSWORD'] }),
            ],
            coworkers: [
                { id: 'foreman', engineAgentId: 'foreman', name: 'Chief of Staff', spaceId: '', canManage: false },
                { id: SOCIALS, engineAgentId: 'eng-socials', name: 'Rerun Socials', spaceId: BOX, canManage: true },
            ],
            canAdd: true,
            isAdmin: false,
            canRename: true,
        })
        const { GET } = await import('@/app/api/v1/vault/route')

        const read = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault))) as { entries: { id: string; state: string; icon: string | null; account: string | null; detail: string | null; coworkerIds: string[]; variables?: string[]; login?: { site: string } }[]; boxes: unknown; coworkers: { kind: string; boxId: string | null }[] }

        expect(read.entries.map(({ id, state, icon }) => ({ id, state, icon }))).toEqual([
            { id: GMAIL, state: 'connected', icon: '/services/gmail.svg' },
            { id: STRIPE, state: 'signedOut', icon: '/services/stripe.svg' },
            { id: NOTION, state: 'toConnect', icon: null },
            { id: 'vlt_key', state: 'connected', icon: null },
            { id: 'vlt_login', state: 'connected', icon: null },
        ])
        expect(read.entries[0].account).toBe('theo@rerun.build')
        expect(read.entries[1].coworkerIds).toEqual([SOCIALS])
        expect(read.entries[3].detail).toBe('OPENAI_API_KEY')
        expect(read.entries[3].variables).toEqual(['OPENAI_API_KEY'])
        expect(read.entries[0]).not.toHaveProperty('variables')
        expect(read.entries[3]).not.toHaveProperty('login')
        expect(read.entries[4]).toMatchObject({ account: 'ops@acme.test', detail: 'portal.test', login: { site: 'portal.test' }, variables: ['LOGIN_PORTAL_TEST_PASSWORD'] })
        expect(read.boxes).toEqual([{ id: BOX, name: 'Growth' }])
        expect(read.coworkers.map(({ kind, boxId }) => ({ kind, boxId }))).toEqual([
            { kind: 'foreman', boxId: null },
            { kind: 'coworker', boxId: BOX },
        ])
    })

    it('offers the catalog without the paid apps, with the sentences of its sheet', async () => {
        const catalog = [
            { slug: 'gmail', name: 'Gmail', icon: null, category: 'productivity', summary: 'Read and send emails.', multiInstance: true, thirdParty: false, authMethods: [] },
            { slug: 'linkedin-pro', name: 'LinkedIn Pro', icon: null, category: 'marketing', summary: '', multiInstance: false, thirdParty: false, authMethods: [], paidApp: 'linkedin' },
        ]
        install.vaultCatalog.mockImplementation(async (_workspaceId: number, { connects }: { connects: (app: string) => boolean }) => catalog.filter(app => !app.paidApp || connects(app.paidApp)))
        services.getCatalogCopy.mockResolvedValue(new Map([['gmail', { featuredRank: 1, can: 'Your coworkers will read your emails.', summaryI18n: {}, canI18n: {} }]]))
        const { GET } = await import('@/app/api/v1/vault/catalog/route')

        const apps = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog))) as { slug: string; featuredRank: number | null; can: string }[]

        expect(apps).toEqual([expect.objectContaining({ slug: 'gmail', featuredRank: 1, can: 'Your coworkers will read your emails.' })])
    })

    it('tells the phone which app only the team turns on', async () => {
        install.vaultCatalog.mockResolvedValue([{ slug: 'ledger', name: 'Ledger', icon: null, category: 'payments', summary: '', multiInstance: true, thirdParty: false, authMethods: [], needsTeamActivation: true }])
        const { GET } = await import('@/app/api/v1/vault/catalog/route')

        const apps = await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog))
        expect(apps).toEqual([expect.objectContaining({ slug: 'ledger', needsTeamActivation: true })])
    })

    it('adds an app that waits for its sign-in', async () => {
        install.addVaultService.mockResolvedValue({ status: 'needs_auth', item: { id: NOTION, label: undefined } as VaultItemSummary, oauth: {} })
        const { POST } = await import('@/app/api/v1/vault/services/[slug]/route')

        const added = await expectContract(mobileApi.addVaultService, await callRoute(POST, mobileApi.addVaultService, { params: { slug: 'notion' }, body: {} }))

        expect(added).toEqual({ status: 'needs_auth', itemId: NOTION, account: null })
        expect(install.addVaultService).toHaveBeenCalledWith({ slug: 'notion', values: undefined, authMethodId: undefined, agentIds: undefined }, expect.objectContaining({ workspaceId: 7 }))
    })

    it('keys an entry waiting for its key', async () => {
        install.reconfigureVaultService.mockResolvedValue({ status: 'installed', item: { id: STRIPE, label: 'Rerun (live)' } as VaultItemSummary })
        const { POST } = await import('@/app/api/v1/vault/[id]/configure/route')

        expect(await expectContract(mobileApi.configureVaultEntry, await callRoute(POST, mobileApi.configureVaultEntry, { params: { id: STRIPE }, body: { values: { STRIPE_SECRET_KEY: 'rk_live_x' } } }))).toEqual({ status: 'installed', itemId: STRIPE, account: 'Rerun (live)' })
    })

    it('replaces the value of a secret, and refuses a variable it does not hold or no value at all', async () => {
        const { POST } = await import('@/app/api/v1/vault/[id]/values/route')

        expect(await expectContract(mobileApi.replaceVaultValues, await callRoute(POST, mobileApi.replaceVaultValues, { params: { id: 'vlt_key' }, body: { values: { OPENAI_API_KEY: 'sk-new' } } }))).toBeUndefined()
        expect(install.replaceSecretValues).toHaveBeenCalledWith('vlt_key', { OPENAI_API_KEY: 'sk-new' }, expect.objectContaining({ workspaceId: 7 }))

        install.replaceSecretValues.mockRejectedValueOnce(new AccessDeniedError('vaultKeysUnknown'))
        await expectContract(mobileApi.replaceVaultValues, await callRoute(POST, mobileApi.replaceVaultValues, { params: { id: 'vlt_key' }, body: { values: { OTHER_KEY: 'x' } } }), 403)

        expect((await callRoute(POST, mobileApi.replaceVaultValues, { params: { id: 'vlt_key' }, body: { values: {} } })).status).toBe(400)
    })

    it('starts a sign-in and claims it for its entry', async () => {
        connect.startVaultSignIn.mockResolvedValue({ url: 'https://app.rerun.build/api/oauth/mobile/start?t=abc', returnUrl: 'rerun://oauth' })
        const { POST: start } = await import('@/app/api/v1/vault/[id]/connect/route')
        expect(await expectContract(mobileApi.connectVaultEntry, await callRoute(start, mobileApi.connectVaultEntry, { params: { id: NOTION } }))).toEqual({ url: 'https://app.rerun.build/api/oauth/mobile/start?t=abc', returnUrl: 'rerun://oauth' })

        const { POST: claim } = await import('@/app/api/v1/vault/[id]/authorized/route')
        expect(await expectContract(mobileApi.claimVaultSignIn, await callRoute(claim, mobileApi.claimVaultSignIn, { params: { id: NOTION }, body: { claim: 'c1' } }))).toBeUndefined()
        expect(connect.claimVaultSignIn).toHaveBeenCalledWith(NOTION, 'c1', expect.objectContaining({ activate: true }))
    })

    it('shares an entry with every coworker, or switches some', async () => {
        const { POST } = await import('@/app/api/v1/vault/[id]/coworkers/route')

        await expectContract(mobileApi.setVaultEntryAccess, await callRoute(POST, mobileApi.setVaultEntryAccess, { params: { id: GMAIL }, body: { everyone: true } }))
        expect(vault.shareVaultEntry).toHaveBeenCalledWith(GMAIL, true, expect.anything())

        await expectContract(mobileApi.setVaultEntryAccess, await callRoute(POST, mobileApi.setVaultEntryAccess, { params: { id: GMAIL }, body: { agentIds: [SOCIALS], on: false } }))
        expect(vault.setVaultEntryCoworkers).toHaveBeenCalledWith(GMAIL, [SOCIALS], false, expect.anything())
    })

    it('says whether an app asks before posting, and switches it', async () => {
        const xServer = { name: 'x', args: [], env: {}, headers: {}, askBeforeWriting: true }
        const docsServer = { name: 'docs', url: 'https://docs.test/mcp', args: [], env: {}, headers: {} }
        vault.listVault.mockResolvedValue({ entries: [entry({ id: STRIPE, slug: 'x', name: 'X', managed: { provider: 'x', serverName: 'x' }, mcpServers: [xServer] }), entry({ id: NOTION, slug: 'notion', name: 'Notion', mcpServers: [docsServer] }), entry({})], coworkers: [], canAdd: true, isAdmin: false, canRename: true })
        const { GET } = await import('@/app/api/v1/vault/route')

        const read = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault))) as { entries: { askBeforeWriting?: boolean }[] }
        expect(read.entries.map(item => item.askBeforeWriting)).toEqual([true, false, undefined])

        const { POST } = await import('@/app/api/v1/vault/[id]/approval/route')
        await expectContract(mobileApi.setVaultEntryApproval, await callRoute(POST, mobileApi.setVaultEntryApproval, { params: { id: STRIPE }, body: { askBeforeWriting: false } }))
        expect(vault.setVaultEntryAskBeforeWriting).toHaveBeenCalledWith(STRIPE, false, expect.anything())
    })

    // RER-1666: the phone names the account it just connected, as the web's "Name this account" does.
    it('says whether the box keeps a name, and names an account', async () => {
        vault.listVault.mockResolvedValue({ entries: [entry({ label: '@northwind.studio' })], coworkers: [], canAdd: true, isAdmin: false, canRename: true })
        const { GET } = await import('@/app/api/v1/vault/route')

        const read = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault))) as { canRename?: boolean; entries: { account: string | null }[] }
        expect(read.canRename).toBe(true)
        expect(read.entries[0].account).toBe('@northwind.studio')

        const { POST } = await import('@/app/api/v1/vault/[id]/name/route')
        await expectContract(mobileApi.renameVaultEntry, await callRoute(POST, mobileApi.renameVaultEntry, { params: { id: GMAIL }, body: { name: 'Brand account' } }))
        expect(vault.renameVaultEntry).toHaveBeenCalledWith(GMAIL, 'Brand account', expect.anything())
    })

    it('says which folders a Google Drive account is held to, browses its Drive and changes them', async () => {
        const folders = [{ folderId: 'F1', path: [{ id: 'F1', name: 'AI Marketing OS' }] }]
        vault.listVault.mockResolvedValue({ entries: [entry({ id: STRIPE, slug: 'google-drive', name: 'Google Drive', composio: { toolkit: 'googledrive', serverName: 'google-drive' }, driveFolders: folders }), entry({ id: NOTION, slug: 'google-drive', name: 'Google Drive', driveFolders: null }), entry({})], coworkers: [], canAdd: true, isAdmin: false, canRename: true })
        const { GET } = await import('@/app/api/v1/vault/route')

        const read = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault))) as { entries: { driveFolders?: unknown }[] }
        expect(read.entries.map(item => item.driveFolders)).toEqual([folders, null, undefined])

        drive.browseVaultDriveFolders.mockResolvedValueOnce({ folders: [{ id: 'F1', name: 'AI Marketing OS', hasChildren: true }] }).mockResolvedValueOnce({ hits: [{ folder: { id: 'F2', name: 'Briefs', hasChildren: false }, path: [{ id: 'F1', name: 'AI Marketing OS' }, { id: 'F2', name: 'Briefs' }], inMyDrive: true }] })
        const browse = await import('@/app/api/v1/vault/[id]/drive/folders/route')
        expect(await expectContract(mobileApi.listVaultDriveFolders, await callRoute(browse.GET, mobileApi.listVaultDriveFolders, { params: { id: STRIPE }, query: {} }))).toEqual({ folders: [{ id: 'F1', name: 'AI Marketing OS', hasChildren: true }] })
        await expectContract(mobileApi.listVaultDriveFolders, await callRoute(browse.GET, mobileApi.listVaultDriveFolders, { params: { id: STRIPE }, query: { q: 'brief' } }))
        expect(drive.browseVaultDriveFolders).toHaveBeenLastCalledWith(STRIPE, { q: 'brief' }, expect.anything())

        const scope = await import('@/app/api/v1/vault/[id]/drive/scope/route')
        await expectContract(mobileApi.setVaultDriveScope, await callRoute(scope.POST, mobileApi.setVaultDriveScope, { params: { id: STRIPE }, body: { folders } }))
        expect(drive.setVaultDriveScope).toHaveBeenCalledWith(STRIPE, folders, expect.anything())
        await expectContract(mobileApi.setVaultDriveScope, await callRoute(scope.POST, mobileApi.setVaultDriveScope, { params: { id: STRIPE }, body: { folders: [] } as never }), 400)
    })

    it("says which folders a OneDrive account is held to, only to the builds that read a OneDrive folder's id", async () => {
        vi.stubEnv('MOBILE_IOS_ONEDRIVE_SCOPE_BUILD', '100')
        const folders = [{ folderId: 'D4648F06C91D9D3D!54927', path: [{ id: 'D4648F06C91D9D3D!54927', name: 'Family' }] }]
        const onedrive = { slug: 'onedrive', name: 'OneDrive', composio: { toolkit: 'one_drive', serverName: 'onedrive' } }
        vault.listVault.mockResolvedValue({ entries: [entry({ id: STRIPE, ...onedrive, driveFolders: folders }), entry({ id: NOTION, ...onedrive, driveFolders: null }), entry({ slug: 'google-drive', name: 'Google Drive', composio: { toolkit: 'googledrive', serverName: 'google-drive' }, driveFolders: null })], coworkers: [], canAdd: true, isAdmin: false, canRename: true })
        const { GET } = await import('@/app/api/v1/vault/route')

        const older = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault, { client: 'ios/1.4.0 (99)' }))) as { entries: { driveFolders?: unknown }[] }
        const knowing = (await expectContract(mobileApi.listVault, await callRoute(GET, mobileApi.listVault, { client: 'ios/1.4.0 (100)' }))) as { entries: { driveFolders?: unknown }[] }
        expect(older.entries.map(item => item.driveFolders)).toEqual([undefined, undefined, null])
        expect(knowing.entries.map(item => item.driveFolders)).toEqual([folders, null, null])
        vi.unstubAllEnvs()
    })

    it('prices an app paid per call in the catalog', async () => {
        install.vaultCatalog.mockResolvedValue([{ slug: 'x', name: 'X (Twitter)', icon: null, category: 'marketing', summary: '', multiInstance: true, thirdParty: false, authMethods: [], usagePrice: { operation: 'post', billedMicros: 18_750 } }])
        const { GET } = await import('@/app/api/v1/vault/catalog/route')

        const apps = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog))) as { usagePrice?: unknown }[]
        expect(apps[0]?.usagePrice).toEqual({ operation: 'post', billedMicros: 18_750 })
    })

    it('refuses a member who may not change an entry', async () => {
        vault.shareVaultEntry.mockRejectedValue(new AccessDeniedError('vaultAdminOnly'))
        const { POST } = await import('@/app/api/v1/vault/[id]/coworkers/route')

        await expectContract(mobileApi.setVaultEntryAccess, await callRoute(POST, mobileApi.setVaultEntryAccess, { params: { id: GMAIL }, body: { everyone: true } }), 403)
    })

    it('removes an entry', async () => {
        vault.deleteVaultEntry.mockResolvedValue({ detached: [] })
        const { DELETE } = await import('@/app/api/v1/vault/[id]/route')

        expect(await expectContract(mobileApi.deleteVaultEntry, await callRoute(DELETE, mobileApi.deleteVaultEntry, { params: { id: GMAIL } }))).toBeUndefined()
        expect(vault.deleteVaultEntry).toHaveBeenCalledWith(GMAIL, expect.anything())
    })
})
