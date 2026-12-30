import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { EngineTrigger } from '@/lib/engine/types'
import { fakeTables } from '@/test/supabase-fake'
import { linkupApp } from './registry'
import { addonTriggersOf, eventsOfWakeText, keepTriggerToken, mailTrigger, reconcileWakeTriggers, removeAddonTrigger, repairAccountTrigger, setAccountEvents, setMailLevel, switchAddonTrigger } from './wake-triggers'

type Row = Record<string, unknown>

// The triggers the engine holds, by slug: made, changed and deleted as its API does.
const engine = vi.hoisted(() => ({ triggers: new Map<string, Record<string, unknown>>(), down: false, tokens: 0 }))

vi.mock('@/app/api/_services/workspace-engine.service', () => ({
    getWorkspaceConnection: vi.fn(async () => {
        if (engine.down) throw new Error('machine off')
        return { baseUrl: 'http://engine', apiKey: 'k' }
    }),
}))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })) }))
vi.mock('@/lib/engine/client', () => {
    class EngineRequestError extends Error {
        constructor(readonly status: number) {
            super(`engine answered ${status}`)
        }
    }
    const found = (slug: string) => {
        const trigger = engine.triggers.get(slug)
        if (!trigger) throw new EngineRequestError(404)
        return trigger
    }
    return {
        EngineRequestError,
        getAgent: vi.fn(),
        patchMcpServers: vi.fn(),
        getTrigger: vi.fn(async (_conn: unknown, _agent: string, slug: string) => ({ ...found(slug) })),
        createTrigger: vi.fn(async (_conn: unknown, _agent: string, params: { name: string }) => {
            const slug = params.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
            engine.triggers.set(slug, { verification: null, unreadableVerification: false, managedBy: null, ...params, slug, token: `new-${++engine.tokens}` })
            return { ...found(slug) }
        }),
        updateTrigger: vi.fn(async (_conn: unknown, _agent: string, slug: string, patch: object) => ({ ...Object.assign(found(slug), patch) })),
        deleteTrigger: vi.fn(async (_conn: unknown, _agent: string, slug: string) => void engine.triggers.delete(slug)),
    }
})

const CONN = { baseUrl: 'http://engine', apiKey: 'k' }
const NORA = { id: 'nora', workspace_id: 7, engine_agent_id: 'e-nora' }
const textFor = (...events: string[]) => linkupApp('linkedin').wakeTrigger.prompt(events)

function onEngine(slug: string, over: Row = {}): Row {
    const trigger = { slug, name: slug, token: 'tok', body: textFor('message_received'), methods: ['POST'], enabled: true, verification: null, unreadableVerification: false, managedBy: 'linkedin', ...over }
    engine.triggers.set(slug, trigger)
    return trigger
}

function workspace({ binding = {}, mail = {} }: { binding?: Row; mail?: Row } = {}) {
    const tables = {
        agents: [{ ...NORA, email_level: 'open', email_level_when_on: null, email_trigger_slug: null, email_trigger_token: null, ...mail }] as Row[],
        app_connections: [{ id: 'conn-a', provider_member_id: 'ada' }] as Row[],
        app_connection_agents: [{ agent_id: 'nora', app_slug: 'linkedin', connection_id: 'conn-a', wake_on_events: ['message_received'], trigger_slug: 'linkedin-events', trigger_token: 'tok', ...binding }] as Row[],
    }
    return { db: fakeTables(tables).client, binding: tables.app_connection_agents[0], agent: tables.agents[0] }
}

const live = () => [...engine.triggers.values()] as unknown as EngineTrigger[]

beforeEach(() => {
    engine.triggers.clear()
    engine.down = false
    engine.tokens = 0
})

describe('an event the engine turned away', () => {
    it('switches the setting off when its trigger was paused, rather than leaving it on for nothing', async () => {
        const { db, binding } = workspace()
        onEngine('linkedin-events', { enabled: false })

        expect(await repairAccountTrigger(db, CONN, NORA, 'conn-a')).toBeNull()

        expect(binding).toMatchObject({ wake_on_events: [], trigger_slug: 'linkedin-events' })
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ enabled: false })
    })

    it('puts back a trigger that was deleted', async () => {
        const { db, binding } = workspace()

        expect(await repairAccountTrigger(db, CONN, NORA, 'conn-a')).toEqual({ slug: 'linkedin-events', token: 'new-1' })

        expect(binding).toMatchObject({ wake_on_events: ['message_received'], trigger_token: 'new-1' })
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ enabled: true, managedBy: 'linkedin', body: textFor('message_received') })
    })

    it('takes a token changed on the engine, and lifts a check the hub cannot pass', async () => {
        const { db, binding } = workspace()
        onEngine('linkedin-events', { token: 'rotated', verification: { mode: 'hmac', secret: 'S', header: 'X-Sig', prefix: '' } })

        expect(await repairAccountTrigger(db, CONN, NORA, 'conn-a')).toEqual({ slug: 'linkedin-events', token: 'rotated' })

        expect(binding).toMatchObject({ trigger_token: 'rotated' })
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ verification: null })
    })
})

describe('the events of an account', () => {
    it('pause the trigger when the last one goes off, and start the same one again', async () => {
        const { db, binding } = workspace()
        onEngine('linkedin-events', { body: 'Only answer recruiters.' })

        await setAccountEvents(db, NORA, 'linkedin', 'conn-a', [])
        expect(binding).toMatchObject({ wake_on_events: [], trigger_slug: 'linkedin-events' })
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ enabled: false })

        await setAccountEvents(db, NORA, 'linkedin', 'conn-a', ['message_received'])
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ enabled: true, body: 'Only answer recruiters.', token: 'tok' })
        expect(binding).toMatchObject({ wake_on_events: ['message_received'], trigger_token: 'tok' })
    })

    it('rewrite the text of the trigger when it is ours, never the customer’s', async () => {
        const { db } = workspace()
        onEngine('linkedin-events')
        await setAccountEvents(db, NORA, 'linkedin', 'conn-a', ['message_received', 'invitation_received'])
        expect(engine.triggers.get('linkedin-events')?.body).toBe(textFor('message_received', 'invitation_received'))

        onEngine('linkedin-events', { body: 'Only answer recruiters.' })
        await setAccountEvents(db, NORA, 'linkedin', 'conn-a', ['message_received', 'invitation_received'])
        expect(engine.triggers.get('linkedin-events')?.body).toBe('Only answer recruiters.')
    })

    it('go off with the machine off, and refuse to go on without a coworker running', async () => {
        const { db, binding } = workspace()
        engine.down = true
        await setAccountEvents(db, NORA, 'linkedin', 'conn-a', [])
        expect(binding).toMatchObject({ wake_on_events: [] })

        await expect(setAccountEvents(db, { ...NORA, engine_agent_id: null }, 'linkedin', 'conn-a', ['message_received'])).rejects.toMatchObject({ code: 'coworkerNotRunning' })
        expect(binding).toMatchObject({ wake_on_events: [] })
    })

    it('make no trigger for Slack: the hub starts its conversation itself', async () => {
        const { db, binding } = workspace({ binding: { app_slug: 'slack', wake_on_events: ['dm', 'mention', 'thread'], trigger_slug: null, trigger_token: null } })
        await setAccountEvents(db, NORA, 'slack', 'conn-a', ['dm'])
        expect(binding).toMatchObject({ wake_on_events: ['dm'], trigger_slug: null })
        expect(engine.triggers.size).toBe(0)
    })

    it('are read back from a text of ours, in whatever order they were chosen', () => {
        expect(eventsOfWakeText('linkedin', textFor('invitation_received', 'message_received'))).toEqual(['invitation_received', 'message_received'])
        expect(eventsOfWakeText('linkedin', 'Only answer recruiters.')).toBeNull()
        expect(eventsOfWakeText('slack', '')).toBeNull()
    })
})

describe('a mail address', () => {
    const MAIL = { email_trigger_slug: 'email-to-your-address', email_trigger_token: 'tok' }

    it('is switched off when its trigger was paused, and gets its level back with it', async () => {
        const { db, agent } = workspace({ mail: { ...MAIL, email_level: 'strict' } })
        onEngine('email-to-your-address', { enabled: false, managedBy: 'email' })

        expect(await mailTrigger(db, CONN, NORA, { refused: true })).toBeNull()
        expect(agent).toMatchObject({ email_level: 'off', email_level_when_on: 'strict' })

        await setMailLevel(db, NORA, 'on')
        expect(agent).toMatchObject({ email_level: 'strict', email_level_when_on: null })
        expect(engine.triggers.get('email-to-your-address')).toMatchObject({ enabled: true })
    })

    it('stays off while the machine does not answer, and goes on at the next try', async () => {
        const { db, agent } = workspace({ mail: { ...MAIL, email_level: 'off', email_level_when_on: 'strict' } })
        onEngine('email-to-your-address', { enabled: false, managedBy: 'email' })

        engine.down = true
        await expect(setMailLevel(db, NORA, 'on')).rejects.toThrow('machine off')
        expect(agent).toMatchObject({ email_level: 'off', email_level_when_on: 'strict' })

        engine.down = false
        await setMailLevel(db, NORA, 'on')
        expect(agent).toMatchObject({ email_level: 'strict', email_level_when_on: null })
        expect(engine.triggers.get('email-to-your-address')).toMatchObject({ enabled: true })
    })

    it('changes who may write without asking the machine', async () => {
        const { db, agent } = workspace({ mail: { ...MAIL, email_level: 'open' } })
        engine.down = true
        await setMailLevel(db, NORA, 'strict')
        expect(agent).toMatchObject({ email_level: 'strict' })
    })

    it('pauses its trigger when it is switched off', async () => {
        const { db, agent } = workspace({ mail: MAIL })
        onEngine('email-to-your-address', { managedBy: 'email' })
        await setMailLevel(db, NORA, 'off')
        expect(agent).toMatchObject({ email_level: 'off', email_level_when_on: 'open' })
        expect(engine.triggers.get('email-to-your-address')).toMatchObject({ enabled: false })
    })

    it('keeps the level it had when it is switched on with nothing kept', async () => {
        const { db, agent } = workspace({ mail: { email_level: 'off' } })
        await setMailLevel(db, NORA, 'on')
        expect(agent).toMatchObject({ email_level: 'open' })
    })
})

describe('from a trigger back to its setting', () => {
    it('switches the events of its account off, then on as its text says', async () => {
        const { db, binding } = workspace({ binding: { wake_on_events: ['message_received', 'accepted_invitation'] } })
        onEngine('linkedin-events', { body: textFor('message_received', 'accepted_invitation') })

        const on = (await addonTriggersOf(db, 'nora')).get('linkedin-events')!
        expect(on).toMatchObject({ addon: 'linkedin', on: true })
        await switchAddonTrigger(db, NORA, 'linkedin-events', on, false)
        expect(binding).toMatchObject({ wake_on_events: [] })

        const off = (await addonTriggersOf(db, 'nora')).get('linkedin-events')!
        expect(off).toMatchObject({ on: false })
        await switchAddonTrigger(db, NORA, 'linkedin-events', off, true)
        expect(binding).toMatchObject({ wake_on_events: ['message_received', 'accepted_invitation'] })
        expect(engine.triggers.get('linkedin-events')).toMatchObject({ enabled: true })
    })

    it('forgets a deleted one with its setting off, and keeps the token of a rotated one', async () => {
        const { db, binding, agent } = workspace({ mail: { email_trigger_slug: 'email-to-your-address', email_trigger_token: 'tok' } })
        onEngine('linkedin-events')
        onEngine('email-to-your-address', { managedBy: 'email' })
        const triggers = await addonTriggersOf(db, 'nora')

        await keepTriggerToken(db, 'nora', triggers.get('linkedin-events')!, 'rotated')
        expect(binding).toMatchObject({ trigger_token: 'rotated' })

        await removeAddonTrigger(db, CONN, NORA, 'linkedin-events', triggers.get('linkedin-events')!)
        await removeAddonTrigger(db, CONN, NORA, 'email-to-your-address', triggers.get('email-to-your-address')!)
        expect(binding).toMatchObject({ wake_on_events: [], trigger_slug: null })
        expect(agent).toMatchObject({ email_level: 'off', email_trigger_slug: null, email_trigger_token: null })
        expect(engine.triggers.size).toBe(0)
    })
})

describe('reading the triggers of a coworker', () => {
    it('settles what was paused or deleted before, and says so', async () => {
        const { db, binding, agent } = workspace({ mail: { email_trigger_slug: 'email-to-your-address', email_trigger_token: 'tok' } })
        onEngine('email-to-your-address', { enabled: false, managedBy: 'email' })

        expect(await reconcileWakeTriggers(db, CONN, NORA, live())).toBe(true)
        expect(binding).toMatchObject({ wake_on_events: ['message_received'], trigger_token: 'new-1' })
        expect(agent).toMatchObject({ email_level: 'off', email_level_when_on: 'open' })
        expect(await reconcileWakeTriggers(db, CONN, NORA, live())).toBe(false)
    })

    it('leaves alone a setting that is off, and an engine that knows nothing of add-ons', async () => {
        const { db } = workspace({ binding: { wake_on_events: [] } })
        onEngine('linkedin-events', { enabled: false })
        expect(await reconcileWakeTriggers(db, CONN, NORA, live())).toBe(false)

        const older = workspace()
        onEngine('linkedin-events', { managedBy: undefined })
        expect(await reconcileWakeTriggers(older.db, CONN, NORA, live())).toBe(false)
    })
})
