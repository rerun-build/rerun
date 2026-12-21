import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase, type SupabaseResult } from '@/test/supabase-fake'
import { reportWhatsAppMessage } from './analytics'
import { loadWhatsAppRecipient } from './recipient'
import { deliverWhatsApp } from './send'
import { isTemplateApproved } from './templates'
import { workActionPhrase } from './trial-phrases'
import { sweepTrialSequence } from './trial-sequence'

vi.mock('./send', () => ({ deliverWhatsApp: vi.fn(), loadWhatsAppLanguage: vi.fn(async () => 'en'), whatsappRefusalSeed: (key: string) => `refused:${key}` }))
vi.mock('./analytics', () => ({ reportWhatsAppMessage: vi.fn() }))
vi.mock('./recipient', () => ({ loadWhatsAppRecipient: vi.fn() }))
vi.mock('./trial-phrases', () => ({ workActionPhrase: vi.fn() }))
vi.mock('./templates', async importOriginal => ({ ...(await importOriginal<typeof import('./templates')>()), isTemplateApproved: vi.fn(() => true) }))
vi.mock('@/ee/lib/lifecycle/recipient', () => ({ loadFirstName: vi.fn(async () => 'Lucien') }))
vi.mock('@/lib/og/board-image', () => ({ boardImageUrl: vi.fn((scene: unknown) => `https://app.rerun.build/og/board?scene=${JSON.stringify(scene)}`) }))

type Tables = Partial<Record<'workspaces' | 'workspace_members' | 'agents' | 'notifications' | 'user_phones' | 'whatsapp_messages' | 'workspace_getting_started' | 'workspace_onboarding' | 'lifecycle_emails' | 'app_build_days' | 'device_tokens', SupabaseResult>>

const HOUR = 60 * 60_000
const START = new Date('2026-10-10T14:00:00.000Z')
const TRIAL_STARTED_AT = '2026-10-10T14:00:00+00:00'
const TRIAL_ENDS_AT = '2026-10-15T14:00:00+00:00'
const DAY_ZERO_EVENING = new Date(START.getTime() + 3.5 * HOUR)
// The first sweep of day 0's slot, which opens three hours after the start.
const DAY_ZERO_FIRST_SWEEP = new Date(START.getTime() + 3 * HOUR + 5 * 60_000)
const DAY_ONE = new Date(START.getTime() + 24.5 * HOUR)
const DAY_THREE = new Date(START.getTime() + 72.5 * HOUR)
const ALL_DONE = { data: [{ item: 'ai_provider' }, { item: 'work_tool' }, { item: 'invite' }] }

function database(overrides: Tables = {}) {
    const tables: Tables = {
        workspaces: { data: [{ id: 7, trial_started_at: TRIAL_STARTED_AT, trial_ends_at: TRIAL_ENDS_AT, subscription_cancel_at: null }] },
        workspace_members: { data: [{ user_id: 'owner' }] },
        agents: { data: [{ id: 'agent-1', name: 'Lead Scout' }] },
        notifications: { data: [{ kind: 'done', message: 'I found 12 founders hiring in Paris.' }] },
        user_phones: { data: { whatsapp_replied_at: null } },
        whatsapp_messages: { data: [] },
        workspace_getting_started: { data: [] },
        workspace_onboarding: { data: { answers: {} } },
        lifecycle_emails: { data: [] },
        app_build_days: { count: 0 },
        device_tokens: { count: 0 },
        ...overrides,
    }
    return fakeSupabase(table => tables[table as keyof Tables])
}

const delivered = () => vi.mocked(deliverWhatsApp).mock.calls[0][1]
const bodyOf = () => delivered().message.components.find(component => component.type === 'body')?.parameters

describe('sweepTrialSequence', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(deliverWhatsApp).mockResolvedValue({ sent: true, id: 'row-1' })
        vi.mocked(loadWhatsAppRecipient).mockResolvedValue({ ok: true, phone: '+32492000000' })
        vi.mocked(isTemplateApproved).mockReturnValue(true)
        vi.mocked(workActionPhrase).mockResolvedValue("answer your team's questions")
    })

    it('reads the trials still running', async () => {
        const db = database()

        await sweepTrialSequence(db.client, DAY_ZERO_EVENING)

        const filters = db.chainsOn('workspaces')[0].map(call => [call.method, ...call.args])
        expect(filters).toContainEqual(['eq', 'subscription_status', 'trialing'])
        expect(filters).toContainEqual(['gt', 'trial_ends_at', DAY_ZERO_EVENING.toISOString()])
        expect(filters).toContainEqual(['not', 'trial_started_at', 'is', null])
    })

    it('asks for the AI on day 0, with no name in the message', async () => {
        const report = await sweepTrialSequence(database().client, DAY_ZERO_EVENING)

        expect(report).toEqual({ considered: 1, sent: [{ workspaceId: 7, key: 'trial_connect_ai' }], skipped: [] })
        expect(delivered()).toMatchObject({ userId: 'owner', workspaceId: 7, dedupeKey: 'trial:7:day0', at: new Date(START.getTime() + 3 * HOUR) })
        expect(delivered().message).toMatchObject({
            slug: 'rerun_trial_connect_ai',
            language: 'en',
            components: [
                { type: 'header', parameters: [{ type: 'image', url: expect.stringContaining('"name":"Lead Scout"') }] },
                { type: 'button', parameters: [{ type: 'text', text: '?panel=ai_providers&ref=whatsapp&wa=trial_connect_ai' }] },
            ],
        })
    })

    it('asks a trial the store runs for the same actions', async () => {
        const store = database({ workspaces: { data: [{ id: 7, trial_started_at: TRIAL_STARTED_AT, trial_ends_at: TRIAL_ENDS_AT, subscription_cancel_at: null, billing_provider: 'apple' }] } })

        expect(await sweepTrialSequence(store.client, DAY_ZERO_EVENING)).toEqual({ considered: 1, sent: [{ workspaceId: 7, key: 'trial_connect_ai' }], skipped: [] })
    })

    it('names the tool ticked at sign-up, and what the coworker would do in it', async () => {
        const db = database({ workspace_getting_started: { data: [{ item: 'ai_provider' }] }, workspace_onboarding: { data: { answers: { tools: ['slack'] } } } })

        await sweepTrialSequence(db.client, DAY_ONE)

        expect(delivered().message.slug).toBe('rerun_trial_connect_channels')
        expect(bodyOf()).toEqual([
            { type: 'text', name: 'tool', text: 'Slack' },
            { type: 'text', name: 'action', text: "answer your team's questions" },
        ])
    })

    it('speaks of LinkedIn and WhatsApp without a tool, or without a phrase for it', async () => {
        await sweepTrialSequence(database({ workspace_getting_started: { data: [{ item: 'ai_provider' }] } }).client, DAY_ONE)

        expect(workActionPhrase).not.toHaveBeenCalled()
        expect(bodyOf()).toEqual([
            { type: 'text', name: 'tool', text: 'LinkedIn and WhatsApp' },
            { type: 'text', name: 'action', text: 'prospect and answer your messages' },
        ])
    })

    it('sends the link to the mobile app on day 3 to someone without it, through the store redirect', async () => {
        await sweepTrialSequence(database({ workspace_getting_started: ALL_DONE }).client, DAY_THREE)

        expect(delivered().message).toMatchObject({
            slug: 'rerun_trial_mobile_app',
            components: [
                { type: 'header', parameters: [{ type: 'image', url: expect.any(String) }] },
                { type: 'body', parameters: [{ type: 'text', name: 'first_name', text: 'Lucien' }] },
                { type: 'button', parameters: [{ type: 'text', text: 'get-app?ref=whatsapp&wa=trial_mobile_app' }] },
            ],
        })
    })

    it('leaves someone who already has the app alone on day 3', async () => {
        expect(await sweepTrialSequence(database({ workspace_getting_started: ALL_DONE, device_tokens: { count: 1 } }).client, DAY_THREE)).toEqual({ considered: 1, sent: [], skipped: [] })
        expect(await sweepTrialSequence(database({ workspace_getting_started: ALL_DONE, app_build_days: { count: 2 } }).client, DAY_THREE)).toEqual({ considered: 1, sent: [], skipped: [] })
        expect(deliverWhatsApp).not.toHaveBeenCalled()
    })

    it('sends nothing until Bird approves the template', async () => {
        vi.mocked(isTemplateApproved).mockReturnValue(false)

        expect(await sweepTrialSequence(database().client, DAY_ZERO_EVENING)).toEqual({ considered: 1, sent: [], skipped: [] })
        expect(deliverWhatsApp).not.toHaveBeenCalled()
    })

    it('asks nothing of a model for someone WhatsApp cannot reach', async () => {
        vi.mocked(loadWhatsAppRecipient).mockResolvedValueOnce({ ok: false, reason: 'no_phone' })

        const report = await sweepTrialSequence(database({ workspace_getting_started: { data: [{ item: 'ai_provider' }] }, workspace_onboarding: { data: { answers: { tools: ['slack'] } } } }).client, DAY_ONE)

        expect(vi.mocked(loadWhatsAppRecipient).mock.calls[0][2]).toBe('marketing')
        expect(workActionPhrase).not.toHaveBeenCalled()
        expect(report.skipped).toEqual(['7: no_phone'])
    })

    it('reports a refusal under the message of the day, on the first sweep of its slot and dated at its opening', async () => {
        vi.mocked(loadWhatsAppRecipient).mockResolvedValue({ ok: false, reason: 'unverified' })

        const first = await sweepTrialSequence(database().client, DAY_ZERO_FIRST_SWEEP)
        const later = database()
        const second = await sweepTrialSequence(later.client, new Date(DAY_ZERO_FIRST_SWEEP.getTime() + HOUR))

        expect(vi.mocked(reportWhatsAppMessage).mock.calls.map(call => call[1])).toEqual([
            {
                userId: 'owner',
                workspaceId: 7,
                message: { key: 'trial_connect_ai', category: 'marketing', language: 'en' },
                status: 'refused',
                reason: 'unverified',
                seed: 'refused:trial:7:day0',
                at: new Date(START.getTime() + 3 * HOUR),
            },
        ])
        expect([first.skipped, second.skipped]).toEqual([['7: unverified'], ['7: unverified']])
        // A later sweep reads no more than the number before giving up.
        expect(later.chainsOn('whatsapp_messages')).toEqual([])
        expect(deliverWhatsApp).not.toHaveBeenCalled()
    })

    it('reports no refusal on a day with nothing to say', async () => {
        vi.mocked(loadWhatsAppRecipient).mockResolvedValue({ ok: false, reason: 'unverified' })

        await sweepTrialSequence(database({ user_phones: { data: { whatsapp_replied_at: '2026-10-10T16:00:00.000Z' } } }).client, DAY_ZERO_FIRST_SWEEP)

        expect(reportWhatsAppMessage).not.toHaveBeenCalled()
    })

    it('stays quiet between two slots and after a reply', async () => {
        expect(await sweepTrialSequence(database().client, new Date(START.getTime() + 12 * HOUR))).toEqual({ considered: 1, sent: [], skipped: [] })

        const report = await sweepTrialSequence(database({ user_phones: { data: { whatsapp_replied_at: '2026-10-10T16:00:00.000Z' } } }).client, DAY_ZERO_EVENING)
        expect(report.skipped).toEqual(['7: replied'])
        expect(deliverWhatsApp).not.toHaveBeenCalled()
    })

    it('carries on past a workspace that throws', async () => {
        vi.mocked(deliverWhatsApp).mockRejectedValueOnce(new Error('bird down'))
        const trial = { trial_started_at: TRIAL_STARTED_AT, trial_ends_at: TRIAL_ENDS_AT, subscription_cancel_at: null }
        const workspaces = { data: [{ id: 7, ...trial }, { id: 8, ...trial }] }

        const report = await sweepTrialSequence(database({ workspaces }).client, DAY_ZERO_EVENING)

        expect(report).toEqual({ considered: 2, sent: [{ workspaceId: 8, key: 'trial_connect_ai' }], skipped: ['7: bird down'] })
    })
})
