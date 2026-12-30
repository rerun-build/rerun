import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, writeMethodOf, type SupabaseCall } from '@/test/supabase-fake'

const MissingTrigger = vi.hoisted(() => class extends Error {
    status = 404
})
const engine = vi.hoisted(() => ({
    fires: [] as Array<{ slug: string; payload: { token: string; body: string; hold?: string; fromMember?: true; readOnly?: true } }>,
    created: 0,
    paused: false,
    outcomes: [] as Array<Record<string, unknown>>,
    heldSupported: true,
    readOnlySupported: true,
}))
// The coworkers' domains organizations verified, and the organization of each workspace.
const organizations = vi.hoisted(() => ({ ofDomain: new Map<string, string>(), ofWorkspace: new Map<number, string>(), mailOff: new Set<number>() }))
// The coworkers' domains workspaces outside any organization verified.
const workspaceDomains = vi.hoisted(() => ({ ofDomain: new Map<string, number>() }))
const mail = vi.hoisted(() => ({ verified: true, from: 'Jane Doe <jane@acme.com>', headers: {} as Record<string, string> }))

vi.mock('server-only', () => ({}))
vi.mock('@rerun/cloud/organizations.server', () => ({ organizationsOfCoworkerDomains: async (domains: string[]) => new Map([...organizations.ofDomain].filter(([domain]) => domains.includes(domain))) }))
vi.mock('@rerun/cloud/coworker-domain.server', () => ({ workspacesOfCoworkerDomains: async (domains: string[]) => new Map([...workspaceDomains.ofDomain].filter(([domain]) => domains.includes(domain))) }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: async () => ({ baseUrl: 'http://engine', apiKey: 'k' }) }))
vi.mock('@/app/api/_services/workspace-sleep.service', () => ({ wakeIfAsleep: vi.fn(async () => false) }))
vi.mock('@/app/api/_services/member-emails.service', () => ({ memberIdsByEmail: async () => new Map([['jane@acme.com', 'user-jane']]) }))
vi.mock('@/lib/apps/connections', () => ({ claimQuota: async () => true }))
vi.mock('@/lib/apps/attachment-tool', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/attachment-tool')>()), copyToFiles: async (_target: unknown, _body: unknown, name: string) => ({ path: `attachments/email/${name}`, size: 3 }) }))
vi.mock('@/lib/foreman/conversation', () => ({ openForemanRoutineThread: vi.fn(async () => ({ id: 'thread-1', userId: 'user-jane' })) }))
vi.mock('@/lib/email/received', () => ({
    readReceivedEmail: async (id: string) => ({ id, from: mail.from, to: ['nora.k7f2@rerun.email'], cc: [], replyTo: [], subject: 'Pipeline review', text: 'Can you join?', html: null, messageId: '<m1@acme.com>', headers: { references: '<m0@acme.com>', ...mail.headers }, senderVerified: mail.verified }),
    listReceivedAttachments: async () => [{ id: 'a1', name: 'invite.ics', size: 300, contentType: 'text/calendar', inline: false, downloadUrl: 'https://files.example/invite.ics' }],
}))
vi.mock('@/lib/engine/client', () => ({
    EngineRequestError: MissingTrigger,
    getTrigger: async (_conn: unknown, _agent: string, slug: string) => {
        if (!engine.paused) throw new MissingTrigger()
        return { slug, token: 'secret', body: 'Mine.', methods: ['POST'], enabled: false, verification: null, managedBy: 'email' }
    },
    updateTrigger: async () => undefined,
    deleteTrigger: async () => undefined,
    supportsHeldTrigger: async () => engine.heldSupported,
    supportsReadOnlyTrigger: async () => engine.readOnlySupported,
    createTrigger: async () => {
        engine.created++
        return { slug: `email-to-your-address-${engine.created}`, token: `token-${engine.created}` }
    },
    fireTrigger: async (_conn: unknown, _agent: string, slug: string, payload: { token: string; body: string; hold?: string; fromMember?: true; readOnly?: true }) => {
        engine.fires.push({ slug, payload })
        return engine.outcomes.shift() ?? { fired: true, status: 202, runId: 'run-1', sessionId: 'session-1' }
    },
}))

const { handleReceivedEmail } = await import('./coworker-email-inbound.service')
const { wakeIfAsleep } = await import('@/app/api/_services/workspace-sleep.service')
const { openForemanRoutineThread } = await import('@/lib/foreman/conversation')

const ICS = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20261216T130000Z\nSUMMARY:Pipeline review\nX-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij\nEND:VEVENT\nEND:VCALENDAR'

type AgentRow = Record<string, unknown>

const nora = (over: AgentRow = {}): AgentRow => ({
    id: 'agent-nora',
    workspace_id: 7,
    kind: 'coworker',
    engine_agent_id: 'nora',
    disabled_at: null,
    email_local_part: 'nora.k7f2',
    email_allowed_senders: [],
    email_unknown_senders: 'ask',
    email_level: 'open',
    email_trigger_slug: 'email-to-your-address',
    email_trigger_token: 'secret',
    ...over,
})

function world(agents: AgentRow[], deliveries = new Set<string>()) {
    return fakeSupabase((table: string, calls: readonly SupabaseCall[]) => {
        if (table === 'agents' && !writeMethodOf(calls)) return { data: calls.some(call => call.method === 'maybeSingle') ? (agents.find(agent => calls.every(call => keeps(agent, call))) ?? null) : agents }
        if (table === 'workspaces') return { data: [...new Set(agents.map(agent => agent.workspace_id as number))].map(id => ({ id, organization_id: organizations.ofWorkspace.get(id) ?? null, coworker_mail_enabled: !organizations.mailOff.has(id) })) }
        if (table === 'app_webhook_events' && writeMethodOf(calls) === 'insert') {
            const id = (calls.find(call => call.method === 'insert')?.args[0] as { event_id: string }).event_id
            if (deliveries.has(id)) return { error: { code: '23505', message: 'duplicate' } }
            deliveries.add(id)
        }
        return undefined
    })
}

const EVENT = { email_id: 'email-1', to: ['Nora <nora.k7f2@rerun.email>'], cc: [] }

beforeEach(() => {
    vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
    vi.stubEnv('ORGANIZATION_EMAIL_FROM_DOMAIN', 'teamhq.cloud')
    organizations.ofDomain = new Map([['agents.nordlys.no', 'org-nordlys'], ['agents.havre.fr', 'org-havre']])
    organizations.ofWorkspace = new Map()
    workspaceDomains.ofDomain = new Map([['agents.acme.com', 7], ['mail.rival.io', 8]])
    organizations.mailOff = new Set()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(ICS)))
    engine.fires.length = 0
    engine.outcomes.length = 0
    engine.created = 0
    engine.paused = false
    engine.heldSupported = true
    engine.readOnlySupported = true
    mail.verified = true
    mail.from = 'Jane Doe <jane@acme.com>'
    mail.headers = {}
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('a mail to a coworker’s address', () => {
    it('wakes the coworker with the sender, the text, the files and the invitation read from them', async () => {
        const db = world([nora()])
        expect(await handleReceivedEmail(db.client, EVENT)).toEqual({ failed: false })
        expect(engine.fires).toHaveLength(1)
        const { slug, payload } = engine.fires[0]
        expect(slug).toBe('email-to-your-address')
        expect(payload.token).toBe('secret')
        expect(payload.hold).toBeUndefined()
        const body = JSON.parse(payload.body)
        expect(body).toMatchObject({
            to: 'nora.k7f2@rerun.email',
            from: { name: 'Jane Doe', address: 'jane@acme.com', member: true },
            subject: 'Pipeline review',
            text: 'Can you join?',
            messageId: '<m1@acme.com>',
            references: '<m0@acme.com>',
            attachments: [{ name: 'invite.ics', path: 'attachments/email/invite.ics' }],
            invitations: [{ title: 'Pipeline review', start: '2026-12-16T13:00:00Z', videoLink: 'https://meet.google.com/abc-defg-hij' }],
        })
        expect(db.writes('app_webhook_events').map(write => write.method)).toEqual(['insert', 'update'])
    })

    it('asks the engine to hold the mail of a stranger, and never hands it to a box that would run it', async () => {
        mail.from = 'paul@unknown.io'
        await handleReceivedEmail(world([nora()]).client, EVENT)
        expect(engine.fires[0].payload.hold).toBe('unknown-sender')
        expect(JSON.parse(engine.fires[0].payload.body).from.member).toBe(false)

        engine.fires.length = 0
        engine.heldSupported = false
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: 'email-2' })
        expect(engine.fires).toHaveLength(0)
    })

    it('at strict, runs a listed address read-only and leaves a member or a stranger unread', async () => {
        mail.from = 'paul@client.com'
        await handleReceivedEmail(world([nora({ email_level: 'strict', email_allowed_senders: ['@client.com'] })]).client, EVENT)
        expect(engine.fires[0].payload).toMatchObject({ readOnly: true })
        expect(engine.fires[0].payload.hold).toBeUndefined()
        expect(engine.fires[0].payload.fromMember).toBeUndefined()

        engine.fires.length = 0
        mail.from = 'Jane Doe <jane@acme.com>'
        await handleReceivedEmail(world([nora({ email_level: 'strict' })]).client, { ...EVENT, email_id: 'email-2' })
        mail.from = 'paul@unknown.io'
        await handleReceivedEmail(world([nora({ email_level: 'strict' })]).client, { ...EVENT, email_id: 'email-3' })
        expect(engine.fires).toHaveLength(0)
    })

    it('holds a strict mail for a person on a box that cannot run it read-only, and never runs it in full', async () => {
        engine.readOnlySupported = false
        mail.from = 'paul@client.com'
        await handleReceivedEmail(world([nora({ email_level: 'strict', email_allowed_senders: ['paul@client.com'] })]).client, EVENT)
        expect(engine.fires[0].payload).toMatchObject({ hold: 'unknown-sender' })
        expect(engine.fires[0].payload.readOnly).toBeUndefined()

        engine.fires.length = 0
        engine.heldSupported = false
        await handleReceivedEmail(world([nora({ email_level: 'strict', email_allowed_senders: ['paul@client.com'] })]).client, { ...EVENT, email_id: 'email-2' })
        expect(engine.fires).toHaveLength(0)
    })

    it('wakes nobody at off, nor anyone of a workspace whose admin turned mail off', async () => {
        await handleReceivedEmail(world([nora({ email_level: 'off' })]).client, EVENT)
        organizations.mailOff = new Set([7])
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: 'email-2' })
        expect(engine.fires).toHaveLength(0)
    })

    it('holds a member whose domain did not vouch for the mail, and ignores a stranger when told to', async () => {
        mail.verified = false
        await handleReceivedEmail(world([nora()]).client, EVENT)
        expect(engine.fires[0].payload.hold).toBe('unknown-sender')

        engine.fires.length = 0
        mail.from = 'paul@unknown.io'
        await handleReceivedEmail(world([nora({ email_unknown_senders: 'ignore' })]).client, { ...EVENT, email_id: 'email-3' })
        expect(engine.fires).toHaveLength(0)
    })

    it('tells the engine a verified member wrote it, so a mail worded to the coworker is not screened, and only then (RER-1633)', async () => {
        await handleReceivedEmail(world([nora()]).client, EVENT)
        expect(engine.fires[0].payload.fromMember).toBe(true)

        engine.fires.length = 0
        mail.from = 'ops@partner.io'
        await handleReceivedEmail(world([nora({ email_allowed_senders: ['ops@partner.io'] })]).client, { ...EVENT, email_id: 'email-allowed' })
        expect(engine.fires[0].payload.hold).toBeUndefined()
        expect(engine.fires[0].payload.fromMember).toBeUndefined()

        engine.fires.length = 0
        mail.from = 'Jane Doe <jane@acme.com>'
        mail.verified = false
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: 'email-unverified' })
        expect(engine.fires[0].payload.hold).toBe('unknown-sender')
        expect(engine.fires[0].payload.fromMember).toBeUndefined()

        engine.fires.length = 0
        mail.from = 'paul@unknown.io'
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: 'email-stranger' })
        expect(engine.fires[0].payload.fromMember).toBeUndefined()
    })

    it('runs a mail once, however often Resend delivers it', async () => {
        const deliveries = new Set<string>()
        await handleReceivedEmail(world([nora()], deliveries).client, EVENT)
        await handleReceivedEmail(world([nora()], deliveries).client, EVENT)
        expect(engine.fires).toHaveLength(1)
    })

    it('takes a delivery back when its run died before releasing it, never while it may still run', async () => {
        const claimedAgo = (ms: number) =>
            fakeSupabase((table: string, calls: readonly SupabaseCall[]) => {
                if (table === 'agents' && !writeMethodOf(calls)) return { data: [nora()] }
                if (table !== 'app_webhook_events') return undefined
                const write = writeMethodOf(calls)
                if (write === 'insert') return { error: { code: '23505', message: 'duplicate' } }
                if (!write) return { data: { processed_at: null, received_at: new Date(Date.now() - ms).toISOString() } }
                if (write === 'update' && calls.some(call => call.method === 'eq' && call.args[0] === 'received_at')) return { data: { event_id: 'taken' } }
                return undefined
            })
        await handleReceivedEmail(claimedAgo(30_000).client, EVENT)
        expect(engine.fires).toHaveLength(0)
        await handleReceivedEmail(claimedAgo(5 * 60_000).client, EVENT)
        expect(engine.fires).toHaveLength(1)
    })

    it('copies nothing a stranger attached until a person runs the mail, and still reads the invitation', async () => {
        mail.from = 'paul@unknown.io'
        await handleReceivedEmail(world([nora()]).client, EVENT)
        const body = JSON.parse(engine.fires[0].payload.body)
        expect(engine.fires[0].payload.hold).toBe('unknown-sender')
        expect(body.attachments).toEqual([{ name: 'invite.ics', contentType: 'text/calendar', size: 300, error: 'Held with the mail: not copied into your files.' }])
        expect(body.invitations).toHaveLength(1)
        // Only the invitation was downloaded, to be read; the file itself was not.
        expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
    })

    it('creates its trigger the first time, and again when the engine lost it', async () => {
        const db = world([nora({ email_trigger_slug: null, email_trigger_token: null })])
        engine.outcomes.push({ fired: false, status: 404 })
        await handleReceivedEmail(db.client, EVENT)
        expect(engine.created).toBe(2)
        expect(engine.fires.map(fire => fire.payload.token)).toEqual(['token-1', 'token-2'])
        expect(db.writes('agents').map(write => write.payload)).toEqual([
            { email_trigger_slug: 'email-to-your-address-1', email_trigger_token: 'token-1' },
            { email_trigger_slug: 'email-to-your-address-2', email_trigger_token: 'token-2' },
        ])
    })

    it('switches the address off when its trigger was paused, and answers Resend that it is done', async () => {
        engine.paused = true
        engine.outcomes.push({ fired: false, status: 404 })
        const db = world([nora({ email_level: 'strict', email_allowed_senders: ['jane@acme.com'] })])
        await handleReceivedEmail(db.client, EVENT)
        expect(engine.fires).toHaveLength(1)
        expect(engine.created).toBe(0)
        expect(db.writes('agents').map(write => write.payload)).toEqual([{ email_level: 'off', email_level_when_on: 'strict' }])
    })

    it('lets Resend deliver again when the engine refused, without waking twice the ones it reached', async () => {
        engine.outcomes.push({ fired: false, status: 500 })
        const db = world([nora()])
        expect(await handleReceivedEmail(db.client, EVENT)).toEqual({ failed: true })
        expect(db.writes('app_webhook_events').map(write => write.method)).toEqual(['insert', 'delete'])
    })

    it('lets Resend deliver again to a workspace asleep, which wakes', async () => {
        vi.mocked(wakeIfAsleep).mockResolvedValueOnce(true)
        const deliveries = new Set<string>()
        const db = world([nora()], deliveries)
        expect(await handleReceivedEmail(db.client, EVENT)).toEqual({ failed: true })
        expect(wakeIfAsleep).toHaveBeenCalledWith(7)
        expect(engine.fires).toHaveLength(0)
        expect(db.writes('app_webhook_events').map(write => write.method)).toEqual(['insert', 'delete'])
    })

    it('opens the Chief of Staff’s thread for the member who wrote', async () => {
        await handleReceivedEmail(world([nora({ id: 'agent-cos', kind: 'foreman', engine_agent_id: 'foreman', email_local_part: 'chief.m3p8' })]).client, { ...EVENT, to: ['chief.m3p8@rerun.email'] })
        expect(openForemanRoutineThread).toHaveBeenCalledWith(7, 'session-1', 'Pipeline review', expect.objectContaining({ userId: 'user-jane' }), 'trigger')
    })

    it('at strict, still gives the Chief of Staff’s thread to the listed member who wrote, in a run that only reads', async () => {
        vi.mocked(openForemanRoutineThread).mockClear()
        await handleReceivedEmail(world([nora({ id: 'agent-cos', kind: 'foreman', engine_agent_id: 'foreman', email_local_part: 'chief.m3p8', email_level: 'strict', email_allowed_senders: ['jane@acme.com'] })]).client, { ...EVENT, to: ['chief.m3p8@rerun.email'] })
        expect(engine.fires[0].payload).toMatchObject({ readOnly: true })
        expect(engine.fires[0].payload.fromMember).toBeUndefined()
        expect(openForemanRoutineThread).toHaveBeenCalledWith(7, 'session-1', 'Pipeline review', expect.objectContaining({ userId: 'user-jane' }), 'trigger')
    })

    it('does nothing for a mail to another domain, or with mail turned off', async () => {
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, to: ['nora.k7f2@elsewhere.com'] })
        vi.stubEnv('COWORKER_EMAIL_DOMAIN', '')
        await handleReceivedEmail(world([nora()]).client, EVENT)
        expect(engine.fires).toHaveLength(0)
    })

    it('reaches an organization’s coworker at its own domain, at the shared one and at the address it had before', async () => {
        organizations.ofWorkspace.set(7, 'org-nordlys')
        for (const [id, to] of [['email-own', 'nora.k7f2@agents.nordlys.no'], ['email-shared', 'nora.k7f2@teamhq.cloud'], ['email-before', 'nora.k7f2@rerun.email']]) {
            await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: id, to: [to] })
        }
        expect(engine.fires.map(fire => JSON.parse(fire.payload.body).to)).toEqual(['nora.k7f2@agents.nordlys.no', 'nora.k7f2@teamhq.cloud', 'nora.k7f2@rerun.email'])
    })

    it('never lets another organization’s domain reach a coworker, nor Rerun’s own', async () => {
        organizations.ofWorkspace.set(7, 'org-nordlys')
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, to: ['nora.k7f2@agents.havre.fr'] })
        organizations.ofWorkspace.clear()
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: 'email-2', to: ['nora.k7f2@agents.nordlys.no'] })
        expect(engine.fires).toHaveLength(0)
    })

    it('reaches a coworker at the domain its workspace verified, and at the address it had before', async () => {
        for (const [id, to] of [['email-own', 'nora.k7f2@agents.acme.com'], ['email-before', 'nora.k7f2@rerun.email']]) {
            await handleReceivedEmail(world([nora()]).client, { ...EVENT, email_id: id, to: [to] })
        }
        expect(engine.fires.map(fire => JSON.parse(fire.payload.body).to)).toEqual(['nora.k7f2@agents.acme.com', 'nora.k7f2@rerun.email'])
    })

    it('never lets another workspace’s domain reach a coworker', async () => {
        await handleReceivedEmail(world([nora()]).client, { ...EVENT, to: ['nora.k7f2@mail.rival.io'] })
        expect(engine.fires).toHaveLength(0)
    })

    it('drops an automated answer', async () => {
        mail.headers = { 'auto-submitted': 'auto-replied' }
        await handleReceivedEmail(world([nora()]).client, EVENT)
        expect(engine.fires).toHaveLength(0)
    })
})

describe('the name of the sender', () => {
    const nameOf = async (from: string) => {
        mail.headers = { from }
        engine.fires.length = 0
        await handleReceivedEmail(world([nora()]).client, EVENT)
        return JSON.parse(engine.fires[0].payload.body).from.name as string | null
    }

    it.each([
        ['"Jane Doe" <jane@acme.com>', 'Jane Doe'],
        ['Jane Doe <jane@acme.com>', 'Jane Doe'],
        ['  "Jane Doe"   <jane@acme.com>', 'Jane Doe'],
        ['"Jane Doe <jane@acme.com>', 'Jane Doe'],
        ['jane@acme.com', null],
        ['<jane@acme.com>', null],
        ['"" <jane@acme.com>', null],
        ['"Jane "JD" Doe" <jane@acme.com>', null],
    ])('reads %s as %s', async (from, name) => {
        expect(await nameOf(from)).toBe(name)
    })

    it('reads a long header in linear time', async () => {
        const started = performance.now()
        expect(await nameOf(`${' '.repeat(3000)}x`)).toBeNull()
        expect(await nameOf(`${'\r\n '.repeat(1000)}x`)).toBeNull()
        expect(performance.now() - started).toBeLessThan(250)
    })
})
