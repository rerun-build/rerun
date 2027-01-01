import { beforeEach, describe, expect, it, vi } from 'vitest'
import { after } from 'next/server'
import { memberActor } from '@/app/api/_auth/access'
import { ensureSessionRow } from '@/app/api/_services/chat.service'
import { holdWhileAsleep } from '@/app/api/_services/held-signals.service'
import { replyAs } from '@/app/api/_services/reply.service'
import { wakeIfAsleep } from '@/app/api/_services/workspace-sleep.service'
import { ApiError } from '@/lib/api-error'
import { claimQuota } from '@/lib/apps/connections'
import { teamsCardSealer } from '@/lib/apps/teams/card-sealer'
import type { CardAction } from '@/lib/apps/teams/cards'
import { sealBotSecrets } from '@/lib/apps/teams/connections'
import type { TeamsActivity } from '@/lib/apps/teams/events'
import { forgetAppTokens } from '@/lib/apps/teams/tokens'
import { startChat } from '@/lib/chat/start-chat'
import { fakeMicrosoft } from '@/test/fake-microsoft'
import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'
import { handleTeamsActivity, handleTeamsCardClick, mayBeForCoworker, type TeamsConnection } from './teams-inbound.service'

vi.mock('next/server', () => ({ after: vi.fn((work: () => unknown) => void work()) }))
vi.mock('@/app/api/_services/chat.service', () => ({ ensureSessionRow: vi.fn(async () => 'row-new') }))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ recordSessionParticipant: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ baseUrl: 'http://engine', apiKey: 'k' })) }))
vi.mock('@/app/api/_services/held-signals.service', () => ({ holdWhileAsleep: vi.fn(async () => false) }))
vi.mock('@/app/api/_services/workspace-sleep.service', () => ({ wakeIfAsleep: vi.fn(async () => false), WORKSPACE_WAKING: 'getting ready' }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/apps/connections', () => ({ claimQuota: vi.fn(async () => true), connectionScope: (id: string) => `connection:${id}`, updateConnection: vi.fn() }))
vi.mock('@/app/api/_services/session-history.service', () => ({ NOT_ARCHIVED: { archived_at: { isNull: true } } }))
vi.mock('@/lib/chat/start-chat', () => ({
    QUEUED_RETRY_DELAYS_MS: [],
    startChat: vi.fn(),
    refusedAsArchived: async (res: Response) => res.status === 409 && ((await res.clone().json().catch(() => null)) as { code?: string } | null)?.code === 'archived',
}))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Nordlys', appUrl: 'https://nordlys.test' })) }))
vi.mock('@/lib/workspace/features.server', async () => {
    const { DEFAULT_WORKSPACE_SETTINGS } = await import('@rerun/contracts')
    return { turnRulesFor: vi.fn(async () => ({ modelChoice: true, privateSetup: false })), workspaceFeaturesOf: vi.fn(async () => DEFAULT_WORKSPACE_SETTINGS.features) }
})
vi.mock('@/app/api/_services/reply.service', () => ({ replyAs: vi.fn(async () => ({ runId: 'run-2' })) }))
vi.mock('@/app/api/_services/approver.service', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_services/approver.service')>()), approverOnlyRefusal: async () => ({ error: 'Only Can can answer this approval.' }) }))
vi.mock('@/app/api/_auth/permissions', () => ({ personRunParams: vi.fn(async () => ({ callableAgentIds: ['eng-lea'], permissions: ['coworkers.use'], hubToken: 'signed' })), personRunIn: <T,>(person: T) => person }))
vi.mock('@/app/api/_auth/access', () => ({ memberActor: vi.fn(async (workspaceId: number, userId: string) => ({ kind: 'user', userId, workspaceId, role: 'admin', boxScope: 'all' })), agentAccessFor: vi.fn(async () => 'manage'), actorPermissions: () => new Set(['coworkers.use']) }))

const TENANT = '11111111-2222-3333-4444-555555555555'
const CHANNEL = '19:sales@thread.tacv2'
const THREAD = `${CHANNEL};messageid=1767000000001`
const THREAD_KEY = `teams:${TENANT}:${THREAD}`
const NOW = new Date('2026-12-31T10:00:00Z')

type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let paul: Row | null
let microsoft: ReturnType<typeof fakeMicrosoft>

function database() {
    const fake = fakeSupabase((table, calls) => {
        const rows = (tables[table] ??= [])
        const write = writeMethodOf(calls)
        const payload = calls.find(call => call.method === write)?.args[0] as Row | undefined
        if (write === 'upsert' || write === 'insert') {
            rows.push({ ...payload })
            return { data: null }
        }
        const matching = rows.filter(row => calls.filter(call => !['from', 'select', 'update', 'order', 'limit', 'maybeSingle', 'single'].includes(call.method)).every(call => keeps(row, call)))
        if (write === 'update') for (const row of matching) Object.assign(row, payload)
        return { data: calls.some(call => call.method === 'maybeSingle') ? (matching[0] ?? null) : matching }
    })
    Object.assign(fake.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: { id, email: 'Paul@Acme.test' } } }) } } })
    return fake.client
}

const connection = (overrides: Partial<TeamsConnection> = {}): TeamsConnection => ({
    id: 'c1',
    workspace_id: 7,
    label: 'Léa',
    status: 'connected',
    pause_reason: null,
    provider_account_id: 'bot-lea',
    provider_credentials: sealBotSecrets({ tenantId: TENANT, objectId: 'o', botName: 'b', clientSecret: 's', version: 1 }),
    connected_by: 'user-admin',
    ...overrides,
})

const BOT = { id: '28:bot-lea' }
const base: TeamsActivity = { type: 'message', id: '1767000000009', timestamp: '2026-12-31T10:00:00Z', serviceUrl: 'https://smba.test/emea/', from: { id: '29:paul', name: 'Paul' }, recipient: BOT }
const mention: TeamsActivity = { ...base, text: '<at>Léa</at> prepare the call', entities: [{ type: 'mention', mentioned: BOT }], conversation: { id: THREAD, conversationType: 'channel', tenantId: TENANT }, channelData: { team: { id: 't-sales', name: 'Acme' }, channel: { id: CHANNEL, name: 'Sales' } } }
const dm: TeamsActivity = { ...base, text: 'hello', conversation: { id: 'a:chat', conversationType: 'personal', tenantId: TENANT } }

const said = () => microsoft.to('/activities', 'POST').map(call => call.body as { type: string; text?: string })
const texts = () => said().flatMap(activity => (activity.text ? [activity.text] : []))
const turn = () => vi.mocked(startChat).mock.calls[0]?.[2]

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-inbound-test-key')
    forgetAppTokens()
    paul = { id: '29:paul', name: 'Paul Martin', email: 'paul@acme.test', tenantId: TENANT, userRole: 'user' }
    microsoft = fakeMicrosoft(call => (call.url.includes('/members/') ? (paul && !call.url.includes('messageid') ? { json: paul } : { status: 404, json: {} }) : undefined))
    tables = {
        app_connection_agents: [{ agent_id: 'agent-1', connection_id: 'c1', wake_on_events: ['dm', 'mention', 'thread'], allowed_chats: null }],
        agents: [{ id: 'agent-1', workspace_id: 7, name: 'Léa', kind: 'coworker', space_id: 'box-1', engine_agent_id: 'eng-lea', disabled_at: null }],
        workspace_apps: [{ workspace_id: 7, app_slug: 'teams', status: 'active', provider_team_id: TENANT }],
        workspace_members: [{ workspace_id: 7, user_id: 'user-paul', organization_staff: false }],
    }
    vi.mocked(startChat).mockResolvedValue(new Response('', { status: 200, headers: { 'x-session-id': 'eng-session-1', 'x-run-id': 'run-1' } }))
})

describe('mayBeForCoworker', () => {
    it('takes what is addressed to it, and in a channel only the threads it holds', async () => {
        const inThread = { ...mention, entities: [] }
        const asked = (activity: TeamsActivity) => mayBeForCoworker(database(), 'c1', TENANT, activity)
        expect(await asked(dm)).toBe(true)
        expect(await asked(mention)).toBe(true)
        expect(await asked(inThread)).toBe(false)
        tables.sessions = [{ id: 'row-1', agent_id: 'agent-1', channel: THREAD_KEY }]
        expect(await asked(inThread)).toBe(true)
        expect(await asked({ ...inThread, from: BOT })).toBe(false)
    })
})

describe('handleTeamsActivity', () => {
    it('starts a conversation on a mention, as the member who wrote, typing, tied to its thread', async () => {
        tables.sessions = [{ id: 'row-new', agent_id: 'agent-1' }]
        await handleTeamsActivity(database(), connection(), mention, NOW)
        expect(said()[0].type).toBe('typing')
        expect(turn()).toMatchObject({ sessionId: undefined, author: { id: 'user-paul', name: 'Paul Martin' }, hubToken: 'signed' })
        expect(turn()?.message).toContain('@Léa prepare the call')
        expect(turn()?.message).toContain('a mention in the channel Sales of Acme')
        expect(turn()?.message).toContain(`channel="${CHANNEL}" thread="1767000000001"`)
        expect(tables.sessions[0].channel).toBe(THREAD_KEY)
        expect(tables.app_connection_chats[0]).toMatchObject({ chat_id: 't-sales', kind: 'team', service_url: 'https://smba.test/emea/' })
    })

    it('answers in its thread without a mention', async () => {
        tables.sessions = [{ id: 'row-1', agent_id: 'agent-1', engine_session_id: 'eng-session-0', channel: THREAD_KEY }]
        await handleTeamsActivity(database(), connection(), { ...mention, text: 'and the numbers?', entities: [] }, NOW)
        expect(turn()).toMatchObject({ sessionId: 'eng-session-0' })
        expect(ensureSessionRow).not.toHaveBeenCalled()
    })

    it('leaves no trace of a message of a channel that is not for it', async () => {
        await handleTeamsActivity(database(), connection(), { ...mention, entities: [] }, NOW)
        expect(startChat).not.toHaveBeenCalled()
        expect(tables.app_connection_chats).toBeUndefined()
        expect(microsoft.calls).toEqual([])
    })

    it('keeps to the channels it was given, and still answers in private', async () => {
        tables.app_connection_agents[0].allowed_chats = ['19:other@thread.tacv2']
        await handleTeamsActivity(database(), connection(), mention, NOW)
        expect(startChat).not.toHaveBeenCalled()
        await handleTeamsActivity(database(), connection(), dm, NOW)
        expect(startChat).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['someone of another organization', { tenantId: 'other' }, 'someone outside the company'],
        ['a guest', { userRole: 'guest' }, 'a guest of the organization'],
        ['someone Teams does not describe', null, 'someone outside the company'],
        ['a colleague with no seat', { email: 'karim@acme.test' }, 'someone of the organization who is not a member'],
    ])('speaks to %s without a member of the workspace behind it', async (_who, change, sender) => {
        paul = change && { ...paul, ...change }
        await handleTeamsActivity(database(), connection(), dm, NOW)
        expect(turn()?.author).toBeUndefined()
        expect(turn()?.hubToken).toBeUndefined()
        expect(turn()?.message).toContain(sender)
    })

    it('says a paused coworker is paused, to who asked and not to a whole thread', async () => {
        tables.sessions = [{ id: 'row-1', agent_id: 'agent-1', channel: THREAD_KEY }]
        await handleTeamsActivity(database(), connection({ status: 'paused' }), { ...mention, entities: [] }, NOW)
        expect(texts()).toEqual([])
        await handleTeamsActivity(database(), connection({ status: 'paused' }), mention, NOW)
        expect(texts()).toHaveLength(1)
        expect(startChat).not.toHaveBeenCalled()
    })

    it('keeps a message while the machine sleeps, and shows it is on it', async () => {
        vi.mocked(holdWhileAsleep).mockResolvedValueOnce(true)
        await handleTeamsActivity(database(), connection(), dm, NOW)
        expect(holdWhileAsleep).toHaveBeenCalledWith(7, { kind: 'teams', connectionId: 'c1', activity: dm })
        expect(said().map(activity => activity.type)).toEqual(['typing'])
        expect(startChat).not.toHaveBeenCalled()
    })

    it('says the limit of the day is reached, that it is busy, or that it could not start', async () => {
        vi.mocked(claimQuota).mockResolvedValueOnce(false)
        await handleTeamsActivity(database(), connection(), dm, NOW)
        vi.mocked(startChat).mockResolvedValueOnce(new Response('', { status: 409 }))
        await handleTeamsActivity(database(), connection(), dm, NOW)
        vi.mocked(startChat).mockRejectedValueOnce(new Error('engine down'))
        await handleTeamsActivity(database(), connection(), dm, NOW)
        expect(texts()).toHaveLength(3)
        expect(new Set(texts()).size).toBe(3)
    })

    it('knows the teams it joins and leaves', async () => {
        const team = { ...base, conversation: { id: CHANNEL, conversationType: 'channel' }, channelData: { team: { id: 't-sales', name: 'Acme', aadGroupId: 'dir-1' } } }
        const client = database()
        await handleTeamsActivity(client, connection(), { ...team, type: 'conversationUpdate', membersAdded: [BOT] }, NOW)
        expect(tables.app_connection_chats).toEqual([expect.objectContaining({ chat_id: 't-sales', title: 'Acme', directory_id: 'dir-1', left_at: null })])
        await handleTeamsActivity(client, connection(), { ...team, type: 'conversationUpdate', membersAdded: [{ id: '29:paul' }] }, NOW)
        expect(tables.app_connection_chats).toHaveLength(1)
        await handleTeamsActivity(client, connection(), { ...team, type: 'conversationUpdate', channelData: { ...team.channelData, eventType: 'channelMemberRemoved' }, membersRemoved: [BOT] }, NOW)
        expect(tables.app_connection_chats[0].left_at).toBeNull()
        await handleTeamsActivity(client, connection(), { ...team, type: 'installationUpdate', action: 'remove' }, NOW)
        expect(tables.app_connection_chats[0].left_at).toBe(NOW.toISOString())
    })
})

describe('handleTeamsCardClick', () => {
    const click = (action: Partial<CardAction> = {}, conversationId = THREAD): TeamsActivity => {
        const sealed = teamsCardSealer.seal(JSON.stringify({ conversationId: 'row-1', toolCallId: 'call-1', kind: 'approval', decision: 'approve', shown: 'Send the offer', ...action }))
        return { ...base, type: 'invoke', name: 'adaptiveCard/action', replyToId: '1767000000005', conversation: { id: conversationId, conversationType: 'channel', tenantId: TENANT }, channelData: mention.channelData, value: { action: { verb: 'answer', data: { sealed } } } }
    }
    const answer = async (activity: TeamsActivity, row = connection()) => JSON.stringify(await handleTeamsCardClick(database(), row, TENANT, activity))

    beforeEach(() => {
        tables.sessions = [{ id: 'row-1', agent_id: 'agent-1', channel: THREAD_KEY }]
    })

    it('answers as the member who clicked, and replaces the card for everyone', async () => {
        expect(await answer(click())).toContain('Approved by Paul Martin')
        expect(replyAs).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-paul' }), { id: 'user-paul', name: 'Paul Martin' }, 'row-1', { action: 'approve', toolCallId: 'call-1' })
        expect(tables.sessions[0].channel_run_id).toBe('run-2')
        expect(after).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(microsoft.to('/activities/1767000000005', 'PUT')).toHaveLength(1))
    })

    it('lets a colleague with no seat answer through whoever added the coworker, a spend aside', async () => {
        paul = { ...paul, email: 'karim@acme.test', name: 'Karim' }
        await answer(click({ kind: 'question', decision: 'answer', answer: 'Hot leads' }))
        expect(replyAs).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-admin' }), { id: 'user-admin', name: 'Karim (Teams)' }, 'row-1', { action: 'reply', toolCallId: 'call-1', text: 'Hot leads' })
        vi.mocked(replyAs).mockClear()
        expect(await answer(click({ kind: 'spend' }))).toContain('Only a member of the Nordlys workspace')
        expect(replyAs).not.toHaveBeenCalled()
    })

    it.each([['another organization', { tenantId: 'other' }], ['a guest', { userRole: 'guest' }], ['nobody Teams can describe', null]])('lets %s approve nothing', async (_who, change) => {
        paul = change && { ...paul, ...change }
        expect(await answer(click())).toContain('Only people of this organization')
        expect(replyAs).not.toHaveBeenCalled()
    })

    it('says a card someone else answered is answered', async () => {
        vi.mocked(replyAs).mockRejectedValueOnce(new ApiError(409, 'Already answered'))
        expect(await answer(click())).toContain('Already answered')
    })

    it('answers no card of another place, another coworker, or that it did not draw', async () => {
        expect(await answer(click({}, '19:elsewhere@thread.tacv2'))).toContain('can only be answered in Nordlys')
        expect(await answer({ ...click(), value: { action: { verb: 'answer', data: { sealed: 'forged' } } } })).toContain('can only be answered in Nordlys')
        tables.sessions[0].agent_id = 'agent-2'
        expect(await answer(click())).toContain('can only be answered in Nordlys')
        expect(replyAs).not.toHaveBeenCalled()
    })

    it('asks to come back once the machine is up', async () => {
        vi.mocked(wakeIfAsleep).mockResolvedValueOnce(true)
        expect(await answer(click())).toContain('getting ready')
        expect(replyAs).not.toHaveBeenCalled()
    })

    it('answers nothing when whoever vouches for it has left', async () => {
        vi.mocked(memberActor).mockResolvedValueOnce(null)
        expect(await answer(click())).toContain('can only be answered in Nordlys')
    })
})
