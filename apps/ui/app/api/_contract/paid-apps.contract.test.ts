import { mobileApi, type PaidAppConnectOutcome, type PaidAppView, type VaultCatalogAppView, type WhatsappRouting } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { AppsOverview } from '@/lib/apps/types'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase } from '@/test/supabase-fake'

// The paid apps as the phone connects them (LinkedIn Pro, WhatsApp Pro, Slack), and the entries the
// Vault adds outside the catalog. The services the web's dialogs call are replaced: what is checked is
// what the routes answer the app.
const apps = vi.hoisted(() => {
    class AppActionError extends Error {
        constructor(
            readonly reason: string,
            readonly code: string,
            readonly params?: Record<string, string>
        ) {
            super(code)
        }
    }
    return { AppActionError, getAppsOverview: vi.fn(), connectLinkedin: vi.fn(), connectWhatsapp: vi.fn(), submitAppCheckpoint: vi.fn(), cancelAppConnect: vi.fn(), resendAppCode: vi.fn(), disconnectConnection: vi.fn() }
})
const slack = vi.hoisted(() => ({ getSlackWorkspace: vi.fn(), connectSlackWorkspace: vi.fn(), addCoworkerToSlack: vi.fn(), removeCoworkerFromSlack: vi.fn() }))
const teams = vi.hoisted(() => ({ getTeamsSetup: vi.fn(), addCoworkerToTeams: vi.fn(), removeCoworkerFromTeams: vi.fn(), disconnectTeams: vi.fn() }))
const telegram = vi.hoisted(() => ({ addCoworkerToTelegram: vi.fn() }))
const routes = vi.hoisted(() => ({ getSenderRouting: vi.fn(), setUnlistedRoute: vi.fn(), addSenderRoute: vi.fn(), setSenderRouteAgent: vi.fn(), removeSenderRoute: vi.fn() }))
const lending = vi.hoisted(() => ({ attachVaultPaidAccount: vi.fn(), detachVaultPaidAccount: vi.fn() }))
const install = vi.hoisted(() => ({ addTestedVaultMcp: vi.fn(), addVaultApi: vi.fn(), addVaultSecret: vi.fn(), vaultCatalog: vi.fn() }))
const flags = vi.hoisted(() => ({ paidAppFlag: vi.fn(async () => true) }))
const computers = vi.hoisted(() => ({ computersOpenTo: vi.fn(() => true), mentionComputerItems: vi.fn(async () => ({ computers: [], engine: 'none' })) }))
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null, db: null as ReturnType<typeof fakeSupabase> | null }))

vi.mock('@/app/api/_services/apps.service', () => apps)
vi.mock('@/app/api/_services/slack-apps.service', () => slack)
vi.mock('@/app/api/_services/teams-apps.service', () => teams)
vi.mock('@/app/api/_services/telegram-apps.service', () => telegram)
vi.mock('@/app/api/_services/sender-routes.service', () => routes)
vi.mock('@/app/api/_services/vault-apps.service', () => lending)
vi.mock('@/app/api/_services/vault-install.service', () => install)
vi.mock('@/app/api/_services/catalog-copy.service', () => ({ getCatalogCopy: vi.fn(async () => new Map()) }))
vi.mock('@/app/api/_services/remote-computer-items.service', () => computers)
vi.mock('@rerun/cloud/apps.server', async importOriginal => ({ ...(await importOriginal<object>()), ...flags }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))

const CONNECTION = '3f6d2c1a-9b7e-4d8f-a2c5-1e0b9d8c7a61'
const COWORKER = '8a1e4f2b-6c3d-4e5a-9b0c-7d2f1e3a4b5c'
const CHIEF_OF_STAFF = '5d9c3b7a-2e1f-4a6b-8c0d-9e8f7a6b5c4d'
const ROUTE = 'c2b7e9d4-1a3f-4e6b-8d5c-0f9a2b1c3d4e'
const PAIRING = 'ABCD-EFGH'
// Assembled at run time: GitHub's push protection takes the literal for a real Slack token.
const FAKE_SLACK_REFRESH_TOKEN = ['xoxe', '1', 'My0xLTEyMzQ1Njc4OTAxLTQ1Njc4OTAxMjM0NQ'].join('-')

const overview = (over: Partial<AppsOverview> = {}): AppsOverview => ({
    slug: 'linkedin',
    name: 'LinkedIn Pro',
    stripeSlots: 1,
    heldSlots: 1,
    slotPriceCents: 3900,
    planPriceCents: 4900,
    interval: 'monthly',
    currency: 'usd',
    workspaceTrialing: false,
    subscribed: true,
    slotsCheckout: false,
    slotsCheckoutTrialDays: 0,
    lifetime: false,
    managed: false,
    slotsEndAt: null,
    resumes: null,
    paused: false,
    subscriberTrialEndsAt: null,
    allowance: 'buy_slot',
    slotsInUse: 1,
    canRemoveSlot: false,
    accountCount: 1,
    connections: [{ id: CONNECTION, label: 'Ada Lovelace', status: 'connected', pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T09:00:00.000Z', agents: [{ id: COWORKER, name: 'Rerun Socials' }] }],
    ...over,
})

const senderRouting = {
    connectionId: CONNECTION,
    label: '+33 6 12 34 56 78',
    senders: [{ id: ROUTE, name: 'Léa', number: '+33611223344', agentId: COWORKER }],
    unlisted: { kind: 'everyone' as const },
    coworkers: [{ id: COWORKER, address: COWORKER, name: 'Rerun Socials' }],
    access: { [COWORKER]: { chats: null, hidden: [], keywords: [], types: [], readOnly: false } },
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    flags.paidAppFlag.mockResolvedValue(true)
    computers.computersOpenTo.mockReturnValue(true)
    apps.getAppsOverview.mockResolvedValue(overview())
    slack.getSlackWorkspace.mockResolvedValue({ teamId: 'T01', teamName: 'Atelier Nord', tokenReady: true })
    for (const call of Object.values(routes)) call.mockResolvedValue(senderRouting)
    state.ctx = contractContext(fakeSupabase())
    state.db = fakeSupabase(table =>
        table === 'agents'
            ? {
                  data: [
                      { id: COWORKER, kind: 'coworker' },
                      { id: CHIEF_OF_STAFF, kind: 'foreman' },
                  ],
              }
            : undefined,
    )
})

describe('a paid app on the phone', { timeout: 30_000 }, () => {
    it('reads the accounts of the workspace and that the next one is bought', async () => {
        const { GET } = await import('@/app/api/v1/apps/[app]/route')
        const view = (await expectContract(mobileApi.getPaidApp, await callRoute(GET, mobileApi.getPaidApp, { params: { app: 'linkedin' } }))) as PaidAppView
        expect(view).toMatchObject({ app: 'linkedin', allowance: 'buy_slot', canConnect: true, slack: null, connections: [{ id: CONNECTION, status: 'connected', agents: [{ id: COWORKER }] }] })
    })

    it('reads the slots set to end that the next account puts back on the bill', async () => {
        apps.getAppsOverview.mockResolvedValue(overview({ allowance: 'free_slot', lifetime: true, slotsEndAt: '2027-01-03T12:00:00.000Z', resumes: { slots: 2, priceCents: 1800 } }))
        const { GET } = await import('@/app/api/v1/apps/[app]/route')
        const view = (await expectContract(mobileApi.getPaidApp, await callRoute(GET, mobileApi.getPaidApp, { params: { app: 'linkedin' } }))) as PaidAppView
        expect(view.resumes).toEqual({ slots: 2, endsAt: '2027-01-03T12:00:00.000Z' })
    })

    it('calls the Chief of Staff by the address the phone reaches it by', async () => {
        const base = overview()
        apps.getAppsOverview.mockResolvedValue(overview({ connections: [{ ...base.connections[0], agents: [{ id: COWORKER, name: 'Rerun Socials' }, { id: CHIEF_OF_STAFF, name: 'Chief of Staff' }] }] }))
        const { GET } = await import('@/app/api/v1/apps/[app]/route')
        const view = (await expectContract(mobileApi.getPaidApp, await callRoute(GET, mobileApi.getPaidApp, { params: { app: 'linkedin' } }))) as PaidAppView
        expect(view.connections[0].agents.map(agent => agent.id)).toEqual([COWORKER, 'foreman'])
    })

    it("reads the customer's Slack beside Slack's coworkers, and that a member does not connect", async () => {
        apps.getAppsOverview.mockResolvedValue(overview({ slug: 'slack', name: 'Slack', allowance: 'subscriber_trial', connections: [] }))
        state.ctx = contractContext(fakeSupabase(), { role: 'member' })
        const { GET } = await import('@/app/api/v1/apps/[app]/route')
        const view = (await expectContract(mobileApi.getPaidApp, await callRoute(GET, mobileApi.getPaidApp, { params: { app: 'slack' } }))) as PaidAppView
        expect(view).toMatchObject({ allowance: 'subscriber_trial', canConnect: false, slack: { teamName: 'Atelier Nord', tokenReady: true } })
    })

    it('reads an app this server does not open as a refusal with its reason', async () => {
        flags.paidAppFlag.mockResolvedValue(false)
        const { GET } = await import('@/app/api/v1/apps/[app]/route')
        const refused = (await expectContract(mobileApi.getPaidApp, await callRoute(GET, mobileApi.getPaidApp, { params: { app: 'whatsapp' } }), 422)) as { reason?: string }
        expect(refused.reason).toBe('not_entitled')
    })

    it('signs in to LinkedIn and stops on the code LinkedIn sent', async () => {
        apps.connectLinkedin.mockResolvedValue({ status: 'checkpoint', connectionId: CONNECTION, checkpointType: 'email', sentTo: 'a***@atelier-nord.fr', link: null })
        const { POST } = await import('@/app/api/v1/apps/[app]/connections/route')
        const body = { country: 'fr', email: 'ada@atelier-nord.fr', password: 'secret' }
        const outcome = (await expectContract(mobileApi.connectPaidAppAccount, await callRoute(POST, mobileApi.connectPaidAppAccount, { params: { app: 'linkedin' }, body }))) as PaidAppConnectOutcome
        expect(outcome).toEqual({ status: 'checkpoint', connectionId: CONNECTION, checkpointType: 'email', sentTo: 'a***@atelier-nord.fr', link: null })
        expect(apps.connectLinkedin).toHaveBeenCalledWith({ country: 'FR', email: 'ada@atelier-nord.fr', password: 'secret' })
    })

    it('links a WhatsApp number with a pairing code and never the QR image', async () => {
        apps.connectWhatsapp.mockResolvedValue({ status: 'checkpoint', connectionId: CONNECTION, checkpointType: 'whatsapp_qr', sentTo: null, link: { qrCodeImage: 'data:image/png;base64,AAAA', pairingCode: PAIRING, expiresInSeconds: 180 } })
        const { POST } = await import('@/app/api/v1/apps/[app]/connections/route')
        const outcome = (await expectContract(mobileApi.connectPaidAppAccount, await callRoute(POST, mobileApi.connectPaidAppAccount, { params: { app: 'whatsapp' }, body: { phoneNumber: '+33612345678', pairingCode: true } }))) as PaidAppConnectOutcome
        expect(outcome).toEqual({ status: 'checkpoint', connectionId: CONNECTION, checkpointType: 'whatsapp_qr', sentTo: null, link: { pairingCode: PAIRING, expiresInSeconds: 180 } })
    })

    it('reads a full set of accounts as a slot to buy', async () => {
        apps.connectLinkedin.mockRejectedValue(new apps.AppActionError('needs_slot', 'appSlotsTaken', { provider: 'LinkedIn' }))
        const { POST } = await import('@/app/api/v1/apps/[app]/connections/route')
        const body = { country: 'FR', loginToken: 'AQEDAR0123456789' }
        const refused = (await expectContract(mobileApi.connectPaidAppAccount, await callRoute(POST, mobileApi.connectPaidAppAccount, { params: { app: 'linkedin' }, body }), 422)) as { reason?: string; code?: string }
        expect(refused).toMatchObject({ reason: 'needs_slot', code: 'appSlotsTaken' })
    })

    it('has no sign-in for Slack, whose coworkers are allowed in on Slack', async () => {
        const { POST } = await import('@/app/api/v1/apps/[app]/connections/route')
        await expectContract(mobileApi.connectPaidAppAccount, await callRoute(POST, mobileApi.connectPaidAppAccount, { params: { app: 'slack' }, body: { phoneNumber: '+33612345678', pairingCode: true } }), 404)
        expect(apps.connectWhatsapp).not.toHaveBeenCalled()
    })

    it('finishes the sign-in with the code, asks for a new one, and drops one left half-way', async () => {
        apps.submitAppCheckpoint.mockResolvedValue({ status: 'connected', connectionId: CONNECTION, label: 'Ada Lovelace', trialEndsAt: '2026-12-23T09:00:00.000Z' })
        apps.resendAppCode.mockResolvedValue({ qrCodeImage: null, pairingCode: PAIRING, expiresInSeconds: 120 })
        const checkpoint = await import('@/app/api/v1/apps/[app]/connections/[id]/checkpoint/route')
        const code = await import('@/app/api/v1/apps/[app]/connections/[id]/code/route')
        const params = { app: 'linkedin', id: CONNECTION }

        const done = (await expectContract(mobileApi.checkPaidAppSignIn, await callRoute(checkpoint.POST, mobileApi.checkPaidAppSignIn, { params, body: { code: ' 123456 ' } }))) as PaidAppConnectOutcome
        expect(done).toMatchObject({ status: 'connected', label: 'Ada Lovelace' })
        expect(apps.submitAppCheckpoint).toHaveBeenCalledWith('linkedin', CONNECTION, '123456')

        expect(await expectContract(mobileApi.resendPaidAppCode, await callRoute(code.POST, mobileApi.resendPaidAppCode, { params }))).toEqual({ link: { pairingCode: PAIRING, expiresInSeconds: 120 } })
        await expectContract(mobileApi.cancelPaidAppSignIn, await callRoute(checkpoint.DELETE, mobileApi.cancelPaidAppSignIn, { params }))
        expect(apps.cancelAppConnect).toHaveBeenCalledWith('linkedin', CONNECTION)
    })

    it('disconnects an account, and takes a coworker out of Slack the way Slack does', async () => {
        const { DELETE } = await import('@/app/api/v1/apps/[app]/connections/[id]/route')
        await expectContract(mobileApi.disconnectPaidAppAccount, await callRoute(DELETE, mobileApi.disconnectPaidAppAccount, { params: { app: 'whatsapp', id: CONNECTION } }))
        await expectContract(mobileApi.disconnectPaidAppAccount, await callRoute(DELETE, mobileApi.disconnectPaidAppAccount, { params: { app: 'slack', id: CONNECTION } }))
        expect(apps.disconnectConnection).toHaveBeenCalledWith('whatsapp', CONNECTION)
        expect(slack.removeCoworkerFromSlack).toHaveBeenCalledWith(CONNECTION)
        await expectContract(mobileApi.disconnectPaidAppAccount, await callRoute(DELETE, mobileApi.disconnectPaidAppAccount, { params: { app: 'teams', id: CONNECTION } }))
        expect(teams.removeCoworkerFromTeams).toHaveBeenCalledWith(CONNECTION)
    })

    it('refuses a step the role does not hold', async () => {
        state.ctx = contractContext(fakeSupabase(), { role: 'member' })
        const { DELETE } = await import('@/app/api/v1/apps/[app]/connections/[id]/route')
        await expectContract(mobileApi.disconnectPaidAppAccount, await callRoute(DELETE, mobileApi.disconnectPaidAppAccount, { params: { app: 'whatsapp', id: CONNECTION } }), 403)
        expect(apps.disconnectConnection).not.toHaveBeenCalled()
    })
})

describe('who answers on a WhatsApp number', () => {
    const params = { app: 'whatsapp', id: CONNECTION }

    it('reads the senders and who gets the others, without what each coworker reads', async () => {
        const { GET } = await import('@/app/api/v1/apps/[app]/connections/[id]/routing/route')
        const view = (await expectContract(mobileApi.getWhatsappRouting, await callRoute(GET, mobileApi.getWhatsappRouting, { params }))) as WhatsappRouting & { access?: unknown }
        expect(view.senders).toEqual(senderRouting.senders)
        expect(view.access).toBeUndefined()
    })

    it('changes who gets the unlisted senders, adds a sender, moves it and takes it away', async () => {
        const routing = await import('@/app/api/v1/apps/[app]/connections/[id]/routing/route')
        const senders = await import('@/app/api/v1/apps/[app]/connections/[id]/routing/senders/route')
        const sender = await import('@/app/api/v1/apps/[app]/connections/[id]/routing/senders/[routeId]/route')

        await expectContract(mobileApi.setWhatsappUnlisted, await callRoute(routing.PUT, mobileApi.setWhatsappUnlisted, { params, body: { kind: 'agent', agentId: COWORKER } }))
        expect(routes.setUnlistedRoute).toHaveBeenCalledWith(CONNECTION, { kind: 'agent', agentId: COWORKER })

        await expectContract(mobileApi.addWhatsappSender, await callRoute(senders.POST, mobileApi.addWhatsappSender, { params, body: { number: '+33611223344', name: '', agentId: COWORKER } }))
        expect(routes.addSenderRoute).toHaveBeenCalledWith(CONNECTION, { number: '+33611223344', name: null, agentId: COWORKER })

        await expectContract(mobileApi.setWhatsappSenderAgent, await callRoute(sender.PATCH, mobileApi.setWhatsappSenderAgent, { params: { ...params, routeId: ROUTE }, body: { agentId: COWORKER } }))
        await expectContract(mobileApi.removeWhatsappSender, await callRoute(sender.DELETE, mobileApi.removeWhatsappSender, { params: { ...params, routeId: ROUTE } }))
        expect(routes.removeSenderRoute).toHaveBeenCalledWith(ROUTE)
    })

    it('has no routing for LinkedIn', async () => {
        const { GET } = await import('@/app/api/v1/apps/[app]/connections/[id]/routing/route')
        await expectContract(mobileApi.getWhatsappRouting, await callRoute(GET, mobileApi.getWhatsappRouting, { params: { app: 'linkedin', id: CONNECTION } }), 404)
    })
})

describe('Slack and the coworkers an account is lent to', () => {
    it("keeps the customer's Slack from the token pasted, and refuses a paste that holds none", async () => {
        slack.connectSlackWorkspace.mockResolvedValue({ teamId: 'T01' })
        const { POST } = await import('@/app/api/v1/apps/[app]/workspace/route')
        const params = { app: 'slack' }
        expect(await expectContract(mobileApi.connectSlackWorkspace, await callRoute(POST, mobileApi.connectSlackWorkspace, { params, body: { pasted: FAKE_SLACK_REFRESH_TOKEN } }))).toEqual({ teamId: 'T01' })
        const refused = (await expectContract(mobileApi.connectSlackWorkspace, await callRoute(POST, mobileApi.connectSlackWorkspace, { params, body: { pasted: 'nothing here' } }), 422)) as { reason?: string }
        expect(refused.reason).toBe('refused')
    })

    it('adds a coworker to Slack and hands the page that allows it in', async () => {
        slack.addCoworkerToSlack.mockResolvedValue({ connectionId: CONNECTION, authorizeUrl: 'https://slack.com/oauth/v2/authorize?client_id=1&state=s' })
        const { POST } = await import('@/app/api/v1/agents/[id]/apps/[app]/route')
        const added = await expectContract(mobileApi.addCoworkerToSlack, await callRoute(POST, mobileApi.addCoworkerToSlack, { params: { id: COWORKER, app: 'slack' } }))
        expect(added).toEqual({ connectionId: CONNECTION, authorizeUrl: 'https://slack.com/oauth/v2/authorize?client_id=1&state=s' })
        expect(slack.addCoworkerToSlack).toHaveBeenCalledWith(COWORKER)
    })

    it("reads where the customer's Microsoft 365 is at, and no other app's", async () => {
        const setup = { status: 'expired', organization: 'Atelier Nord', adminLink: 'https://app.rerun.build/teams-connect?invite=i', signInUrl: 'https://app.rerun.build/api/apps/teams/oauth/start?invite=i' }
        teams.getTeamsSetup.mockResolvedValue(setup)
        const { GET } = await import('@/app/api/v1/apps/[app]/organization/route')
        expect(await expectContract(mobileApi.getTeamsSetup, await callRoute(GET, mobileApi.getTeamsSetup, { params: { app: 'teams' } }))).toEqual(setup)
        await expectContract(mobileApi.getTeamsSetup, await callRoute(GET, mobileApi.getTeamsSetup, { params: { app: 'slack' } }), 404)
    })

    it("disconnects the customer's Microsoft 365, for a role that may connect it", async () => {
        const { DELETE } = await import('@/app/api/v1/apps/[app]/organization/route')
        await expectContract(mobileApi.disconnectTeams, await callRoute(DELETE, mobileApi.disconnectTeams, { params: { app: 'slack' } }), 404)
        state.ctx = contractContext(fakeSupabase(), { role: 'member' })
        await expectContract(mobileApi.disconnectTeams, await callRoute(DELETE, mobileApi.disconnectTeams, { params: { app: 'teams' } }), 403)
        expect(teams.disconnectTeams).not.toHaveBeenCalled()
        state.ctx = contractContext(fakeSupabase(), { role: 'admin' })
        await expectContract(mobileApi.disconnectTeams, await callRoute(DELETE, mobileApi.disconnectTeams, { params: { app: 'teams' } }))
        expect(teams.disconnectTeams).toHaveBeenCalledTimes(1)
    })

    it('puts a coworker in Teams, never the Chief of Staff, and says why when it cannot', async () => {
        teams.addCoworkerToTeams.mockResolvedValue({ connectionId: CONNECTION })
        const { POST } = await import('@/app/api/v1/agents/[id]/apps/[app]/presence/route')
        const add = (id: string) => callRoute(POST, mobileApi.addCoworkerToTeams, { params: { id, app: 'teams' } })
        expect(await expectContract(mobileApi.addCoworkerToTeams, await add(COWORKER))).toEqual({ connectionId: CONNECTION })
        expect(teams.addCoworkerToTeams).toHaveBeenCalledWith(COWORKER)
        await expectContract(mobileApi.addCoworkerToTeams, await add('foreman'), 422)
        expect(teams.addCoworkerToTeams).toHaveBeenCalledTimes(1)
        teams.addCoworkerToTeams.mockRejectedValue(new apps.AppActionError('refused', 'teamsSignInNeeded'))
        await expectContract(mobileApi.addCoworkerToTeams, await add(COWORKER), 422)
    })

    it("gives a coworker the bot whose token was pasted, never the Chief of Staff", async () => {
        telegram.addCoworkerToTelegram.mockResolvedValue({ connectionId: CONNECTION, username: 'lea_octo_bot', trialEndsAt: null })
        const { POST } = await import('@/app/api/v1/agents/[id]/apps/[app]/bot/route')
        const body = { token: ' 123456:ABC-def ' }
        const added = await expectContract(mobileApi.addTelegramBot, await callRoute(POST, mobileApi.addTelegramBot, { params: { id: COWORKER, app: 'telegram' }, body }))
        expect(added).toEqual({ connectionId: CONNECTION, username: 'lea_octo_bot', trialEndsAt: null })
        expect(telegram.addCoworkerToTelegram).toHaveBeenCalledWith(COWORKER, '123456:ABC-def')
        const refused = (await expectContract(mobileApi.addTelegramBot, await callRoute(POST, mobileApi.addTelegramBot, { params: { id: 'foreman', app: 'telegram' }, body }), 422)) as { reason?: string }
        expect(refused.reason).toBe('refused')
    })

    it('lends an account to the Chief of Staff and takes it back', async () => {
        const route = await import('@/app/api/v1/agents/[id]/apps/[app]/connections/[connectionId]/route')
        const params = { id: 'foreman', app: 'linkedin', connectionId: CONNECTION }
        await expectContract(mobileApi.lendPaidAppAccount, await callRoute(route.PUT, mobileApi.lendPaidAppAccount, { params }))
        await expectContract(mobileApi.takeBackPaidAppAccount, await callRoute(route.DELETE, mobileApi.takeBackPaidAppAccount, { params }))
        expect(lending.attachVaultPaidAccount).toHaveBeenCalledWith('linkedin', CONNECTION, 'foreman', expect.objectContaining({ workspaceId: 7 }))
        expect(lending.detachVaultPaidAccount).toHaveBeenCalledWith('linkedin', CONNECTION, 'foreman', expect.objectContaining({ workspaceId: 7 }))
    })
})

describe('the Vault outside the catalog', () => {
    it('adds a server of its own, waiting on its sign-in', async () => {
        install.addTestedVaultMcp.mockResolvedValue({ item: { id: 'vlt_mcp1', kind: 'mcp', name: 'Linear', status: 'needs_auth' }, test: null })
        const { POST } = await import('@/app/api/v1/vault/mcp/route')
        const added = await expectContract(mobileApi.addVaultMcpServer, await callRoute(POST, mobileApi.addVaultMcpServer, { body: { name: 'Linear', url: 'https://mcp.linear.app/mcp' } }))
        expect(added).toEqual({ status: 'needs_auth', itemId: 'vlt_mcp1', account: null })
    })

    it('adds a key of a service outside the catalog', async () => {
        install.addVaultSecret.mockResolvedValue({ id: 'vlt_key1', kind: 'secret', name: 'Mistral', status: 'active' })
        const { POST } = await import('@/app/api/v1/vault/secrets/route')
        const added = await expectContract(mobileApi.addVaultSecret, await callRoute(POST, mobileApi.addVaultSecret, { body: { name: 'Mistral', key: 'MISTRAL_API_KEY', value: 'sk-test' } }))
        expect(added).toEqual({ status: 'installed', itemId: 'vlt_key1', account: null })
        expect(install.addVaultSecret).toHaveBeenCalledWith({ name: 'Mistral', key: 'MISTRAL_API_KEY', value: 'sk-test' }, expect.objectContaining({ workspaceId: 7 }))
    })

    it('adds an API the coworkers call without a shell', async () => {
        install.addVaultApi.mockResolvedValue({ id: 'vlt_api1', kind: 'secret', name: 'Planning API', status: 'active' })
        const { POST } = await import('@/app/api/v1/vault/apis/route')
        const body = { name: 'Planning API', baseUrl: 'https://api.planning.test/v1', methods: ['GET', 'POST'], auth: { mode: 'basic', username: 'planner', password: 'pass' } }
        const added = await expectContract(mobileApi.addVaultApi, await callRoute(POST, mobileApi.addVaultApi, { body }))
        expect(added).toEqual({ status: 'installed', itemId: 'vlt_api1', account: null })
        expect(install.addVaultApi).toHaveBeenCalledWith(body, expect.objectContaining({ workspaceId: 7 }))
    })

    const catalogOf = (apps: VaultCatalogAppView[]) =>
        install.vaultCatalog.mockImplementation(async (_workspaceId: number, { connects }: { connects: (app: string) => boolean }) => apps.filter(app => !app.paidApp || connects(app.paidApp)))

    it('lists the paid apps in the catalog only to the builds that connect them', async () => {
        vi.stubEnv('MOBILE_IOS_PAID_APPS_BUILD', '130')
        catalogOf([
            { slug: 'linkedin-pro', name: 'LinkedIn Pro', icon: null, category: 'marketing', summary: 'Your LinkedIn account', can: 'Your LinkedIn account', featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [], paidApp: 'linkedin' },
            { slug: 'notion', name: 'Notion', icon: null, category: 'productivity', summary: 'Docs', can: 'Docs', featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [] },
        ])
        const { GET } = await import('@/app/api/v1/vault/catalog/route')
        const older = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog, { client: 'ios/1.4.0 (129)' }))) as VaultCatalogAppView[]
        const knowing = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog, { client: 'ios/1.4.0 (130)' }))) as VaultCatalogAppView[]
        expect(older.map(app => app.slug)).toEqual(['notion'])
        expect(knowing.map(app => [app.slug, app.paidApp])).toEqual([
            ['linkedin-pro', 'linkedin'],
            ['notion', undefined],
        ])
    })

    it('lists Telegram only to the builds that know it', async () => {
        vi.stubEnv('MOBILE_IOS_PAID_APPS_BUILD', '130')
        vi.stubEnv('MOBILE_IOS_TELEGRAM_PRO_BUILD', '140')
        catalogOf([
            { slug: 'slack-pro', name: 'Slack', icon: null, category: 'communication', summary: 'Your Slack', can: 'Your Slack', featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [], paidApp: 'slack' },
            { slug: 'telegram-pro', name: 'Telegram', icon: null, category: 'communication', summary: 'A bot per coworker', can: 'A bot per coworker', featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [], paidApp: 'telegram' },
        ])
        const { GET } = await import('@/app/api/v1/vault/catalog/route')
        const older = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog, { client: 'ios/1.5.0 (139)' }))) as VaultCatalogAppView[]
        const knowing = (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog, { client: 'ios/1.5.0 (140)' }))) as VaultCatalogAppView[]
        expect(older.map(app => app.paidApp)).toEqual(['slack'])
        expect(knowing.map(app => app.paidApp)).toEqual(['slack', 'telegram'])
    })

    it('lists Teams only to the builds that know it', async () => {
        vi.stubEnv('MOBILE_IOS_PAID_APPS_BUILD', '130')
        vi.stubEnv('MOBILE_IOS_TEAMS_BUILD', '150')
        catalogOf([{ slug: 'teams-pro', name: 'Microsoft Teams', icon: null, category: 'communication', summary: 'Your Teams', can: 'Your Teams', featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [], paidApp: 'teams' }])
        const { GET } = await import('@/app/api/v1/vault/catalog/route')
        const read = async (client: string) => (await expectContract(mobileApi.browseVaultCatalog, await callRoute(GET, mobileApi.browseVaultCatalog, { client }))) as VaultCatalogAppView[]
        expect(await read('ios/1.6.0 (149)')).toEqual([])
        expect((await read('ios/1.6.0 (150)')).map(app => app.paidApp)).toEqual(['teams'])
    })
})

describe('a computer linked from the settings of the phone', () => {
    it('says whether the caller may link one, before the first is linked', async () => {
        const { GET } = await import('@/app/api/v1/computers/route')
        expect(await expectContract(mobileApi.listComputers, await callRoute(GET, mobileApi.listComputers))).toMatchObject({ computers: [], canLink: true })
        computers.computersOpenTo.mockReturnValue(false)
        expect(await expectContract(mobileApi.listComputers, await callRoute(GET, mobileApi.listComputers))).toMatchObject({ computers: [], canLink: false })
    })
})
