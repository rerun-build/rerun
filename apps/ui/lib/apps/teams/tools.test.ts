import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMicrosoft, type MicrosoftAnswer, type MicrosoftCall } from '@/test/fake-microsoft'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { AppToolRefusal, type AppToolContext } from '../tools'
import { sealBotSecrets } from './connections'
import { TEAMS_TOOLS } from './tools'
import { forgetAppTokens } from './tokens'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const context: AppToolContext = { slug: 'teams', accountId: 'bot-lea', connectionId: 'c1', engineAgentId: 'eng-lea', engine: async () => ({ baseUrl: 'http://engine', apiKey: 'k' }) }
const run = (name: string, params: Record<string, unknown> = {}) => TEAMS_TOOLS.find(tool => tool.name === name)!.run!(context, params)

const EMEA = 'https://smba.trafficmanager.net/emea/'
const team = (id: string, title: string) => ({ connection_id: 'c1', chat_id: id, kind: 'team', title, service_url: EMEA, directory_id: `dir-${id}`, left_at: null, last_message_at: '2026-12-31T10:00:00Z' })
const PAUL = { id: '29:paul', name: 'Paul Martin', email: 'Paul@acme.test', aadObjectId: 'aad-paul' }

function teams({ call }: { call: MicrosoftCall }): MicrosoftAnswer | undefined {
    if (call.url.endsWith('/teams/t-sales/conversations')) return { json: { conversations: [{ id: '19:sales-general', name: null }, { id: '19:leads', name: 'Leads' }] } }
    if (call.url.endsWith('/teams/t-ops/conversations')) return { json: { conversations: [{ id: '19:ops-general' }] } }
    if (call.url.includes('/pagedmembers')) return { json: { members: [PAUL] } }
    if (call.url.endsWith('/v3/conversations')) return { json: { id: (call.body as { isGroup: boolean }).isGroup ? '19:leads;messageid=17' : 'a:dm', activityId: '17' } }
    if (call.url.includes('graph.microsoft.com')) return { json: { id: '17', createdDateTime: '2026-12-31T09:00:00Z', from: { user: { displayName: 'Paul' } }, body: { contentType: 'html', content: '<p>Who <b>calls</b> Acme?</p>' }, value: [] } }
    return undefined
}

let microsoft: ReturnType<typeof fakeMicrosoft>

beforeEach(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-tools-test-key')
    forgetAppTokens()
    microsoft = fakeMicrosoft(call => teams({ call }))
    withServiceRole(
        fakeSupabase(
            tableResolver({
                app_connections: [{ id: 'c1', provider_account_id: 'bot-lea', provider_credentials: sealBotSecrets({ tenantId: 'acme', objectId: 'o', botName: 'b', clientSecret: 's', version: 1 }) }],
                app_connection_chats: [team('t-ops', 'Ops'), team('t-sales', 'Sales')],
            }),
        ),
    )
})

describe('Teams tools', () => {
    it('opens a thread in a channel named by its name, at the address of the region', async () => {
        expect(await run('post_message', { channel: '#leads', text: 'Ready' })).toEqual({ sent: true, team: 'Sales', channel: 'Leads', thread: '17' })
        const [opened] = microsoft.to('/v3/conversations', 'POST')
        expect(opened.url.startsWith(EMEA)).toBe(true)
        expect(opened.body).toMatchObject({ isGroup: true, tenantId: 'acme', channelData: { channel: { id: '19:leads' } }, activity: { text: 'Ready' } })
    })

    it('answers in a thread it is given', async () => {
        await run('post_message', { channel: '19:leads', text: 'Done', thread: '17' })
        expect(microsoft.to('/activities', 'POST')[0].url).toContain(encodeURIComponent('19:leads;messageid=17'))
    })

    it('asks which team when several have that channel, and writes nowhere', async () => {
        await expect(run('post_message', { channel: 'General', text: 'hi' })).rejects.toThrow('Ops > General, Sales > General')
        expect(await run('post_message', { channel: 'Sales > General', text: 'hi' })).toMatchObject({ team: 'Sales' })
        await expect(run('post_message', { channel: 'Board', text: 'hi' })).rejects.toBeInstanceOf(AppToolRefusal)
    })

    it('writes to a person found by their email', async () => {
        await run('send_dm', { person: 'paul@acme.test', text: 'Hello' })
        expect(microsoft.to('/v3/conversations', 'POST').find(call => call.url.endsWith('/v3/conversations'))?.body).toMatchObject({ isGroup: false, members: [{ id: 'aad-paul' }] })
        await expect(run('send_dm', { person: 'eve@other.test', text: 'Hello' })).rejects.toThrow('Nobody with that email')
    })

    it('finds a person once, whatever the number of teams they share with it', async () => {
        expect(await run('find_user', { query: 'mart' })).toEqual({ people: [{ id: 'aad-paul', name: 'Paul Martin', email: 'paul@acme.test' }] })
    })

    it('reads a thread as text, with the token the organization of the customer gives', async () => {
        expect(await run('read_thread', { channel: 'Leads', thread: '17' })).toEqual({ messages: [expect.objectContaining({ from: 'Paul', text: 'Who calls Acme?' })] })
        expect(microsoft.to('/acme/oauth2/v2.0/token')).toHaveLength(1)
        expect(microsoft.to('/teams/dir-t-sales/channels/')).toHaveLength(2)
    })

    it('says what to do about a refusal of Microsoft', async () => {
        microsoft = fakeMicrosoft(call => (call.url.endsWith('/v3/conversations') ? { status: 403, json: {} } : teams({ call })))
        await expect(run('post_message', { channel: 'Leads', text: 'hi' })).rejects.toThrow('ask someone to add you to the team')
    })
})
