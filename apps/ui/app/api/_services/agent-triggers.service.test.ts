import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { createTrigger, deleteTrigger, getTrigger, listTriggers, rotateTriggerToken, updateTrigger } from '@/lib/engine/client'
import { withServiceRole } from '@/test/service-role'
import { fakeTables } from '@/test/supabase-fake'
import { createAgentTrigger, deleteAgentTrigger, listAgentTriggers, readAgentTrigger, rotateAgentTriggerToken, updateAgentTrigger } from './agent-triggers.service'
import { resolveAgentTarget } from './chat.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/client')
vi.mock('./chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => CONN) }))

const CONN = vi.hoisted(() => ({ baseUrl: 'http://engine', apiKey: null }))
const NORA = '3f1b2c4d-0000-4000-8000-000000000001'
const MEMBER: Actor = { kind: 'user', userId: 'u-1', workspaceId: 7, role: 'member', boxScope: 'all' }

let binding: Record<string, unknown>

beforeEach(() => {
    vi.clearAllMocks()
    binding = { agent_id: NORA, app_slug: 'linkedin', connection_id: 'conn-a', wake_on_events: ['message_received'], trigger_slug: 'linkedin-events', trigger_token: 'tok' }
    withServiceRole(fakeTables({ agents: [{ id: NORA, workspace_id: 7, engine_agent_id: 'nora', email_level: 'open', email_trigger_slug: null }], app_connection_agents: [binding] }))
    vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'nora' })
    vi.mocked(getTrigger).mockImplementation(async (_conn, _agent, slug) => live(slug))
    vi.mocked(updateTrigger).mockImplementation(async (_conn, _agent, slug) => live(slug))
    vi.mocked(createTrigger).mockImplementation(async (_conn, _agent, { name }) => live(name))
})

const live = (slug: string) => ({ slug, name: slug, token: 'tok', enabled: true, methods: ['POST'], verification: null, body: 'Mine.' }) as never
const needs = () => vi.mocked(resolveAgentTarget).mock.calls.map(call => call[1])

describe('the trigger of an add-on', () => {
    it('is paused through its setting, by whoever may connect the app', async () => {
        await updateAgentTrigger(NORA, 'linkedin-events', { enabled: false }, MEMBER)
        expect(binding).toMatchObject({ wake_on_events: [] })
        expect(updateTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', 'linkedin-events', { enabled: false })
        expect(needs()).toEqual(['coworkers.edit', 'apps.connect'])
    })

    it('stays as it is for a member who may not connect the app', async () => {
        vi.mocked(resolveAgentTarget).mockImplementation(async (_agent, need) => {
            if (need === 'apps.connect') throw new Error('refused')
            return { conn: CONN, engineAgentId: 'nora' }
        })
        await expect(updateAgentTrigger(NORA, 'linkedin-events', { enabled: false }, MEMBER)).rejects.toThrow('refused')
        await expect(deleteAgentTrigger(NORA, 'linkedin-events', MEMBER)).rejects.toThrow('refused')
        expect(binding).toMatchObject({ wake_on_events: ['message_received'], trigger_slug: 'linkedin-events' })
        expect(deleteTrigger).not.toHaveBeenCalled()
    })

    it('takes a new text, never another way to be called', async () => {
        await updateAgentTrigger(NORA, 'linkedin-events', { enabled: true, body: 'Only answer recruiters.', methods: ['GET'], verification: null }, MEMBER)
        expect(updateTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', 'linkedin-events', { body: 'Only answer recruiters.' })
        expect(needs()).toEqual(['coworkers.edit'])
    })

    it('keeps waking the coworker with the token a rotation gave it', async () => {
        vi.mocked(rotateTriggerToken).mockResolvedValue({ slug: 'linkedin-events', token: 'rotated' } as never)
        await rotateAgentTriggerToken(NORA, 'linkedin-events', MEMBER)
        expect(binding).toMatchObject({ trigger_token: 'rotated' })
    })

    it('is still listed when it could not be put in line with its setting', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(listTriggers).mockResolvedValue([])
        vi.mocked(createTrigger).mockRejectedValue(new Error('engine unreachable'))
        await expect(listAgentTriggers(NORA, MEMBER)).resolves.toEqual([])
    })
})

describe('what a trigger belongs to', () => {
    it('is said by the hub, also for an engine that does not know the add-ons', async () => {
        vi.mocked(listTriggers).mockResolvedValue([live('linkedin-events'), live('stripe')])
        const listed = await listAgentTriggers(NORA, MEMBER)
        expect(listed.map(({ slug, managedBy }) => [slug, managedBy])).toEqual([
            ['linkedin-events', 'linkedin'],
            ['stripe', null],
        ])
    })

    it('is said the same for one trigger read alone', async () => {
        await expect(readAgentTrigger(NORA, 'linkedin-events', MEMBER)).resolves.toMatchObject({ managedBy: 'linkedin' })
        await expect(readAgentTrigger(NORA, 'stripe', MEMBER)).resolves.toMatchObject({ managedBy: null })
    })
})

it('reads as off while its setting is off, whatever the machine last held', async () => {
    binding.wake_on_events = []
    await expect(readAgentTrigger(NORA, 'linkedin-events', MEMBER)).resolves.toMatchObject({ enabled: false, managedBy: 'linkedin' })
})

it('makes a new webhook, never over the trigger of an add-on nor in its name', async () => {
    await expect(createAgentTrigger(NORA, { name: 'LinkedIn  Events', body: 'Mine.' }, MEMBER)).rejects.toMatchObject({ code: 'triggerNameTaken' })
    expect(createTrigger).not.toHaveBeenCalled()

    await createAgentTrigger(NORA, { name: 'Stripe', body: 'Mine.', managedBy: 'linkedin' }, MEMBER)
    expect(createTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', { name: 'Stripe', body: 'Mine.' })
    await updateAgentTrigger(NORA, 'stripe', { body: 'Still mine.', managedBy: 'linkedin' }, MEMBER)
    expect(updateTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', 'stripe', { body: 'Still mine.' })
})

it('leaves a webhook of the customer to its own switch', async () => {
    await updateAgentTrigger(NORA, 'stripe', { enabled: false, methods: ['GET'] }, MEMBER)
    await deleteAgentTrigger(NORA, 'stripe', MEMBER)
    expect(updateTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', 'stripe', { enabled: false, methods: ['GET'] })
    expect(deleteTrigger).toHaveBeenCalledExactlyOnceWith(CONN, 'nora', 'stripe')
    expect(binding).toMatchObject({ wake_on_events: ['message_received'] })
})
