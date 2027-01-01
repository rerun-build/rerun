import { readMachineDisks } from '@rerun/cloud/engines'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminsToAlert, resolveAlert, sendAlert } from '@/app/api/_services/admin-alert.service'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { sendMachineDiskEmail } from '@/app/api/_services/email.service'
import { emitWebhookEvent } from '@/lib/webhooks/emit'
import { alertMachineDisk, diskAlertKey, diskTierKey, planDiskEmail, planDiskWebhooks, sweepMachineDisks, type DiskEmailState } from './machine-disk-alert.service'

vi.mock('@rerun/cloud/engines', () => ({ readMachineDisks: vi.fn() }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: vi.fn(async () => {}), stateDedupKey: (stateKey: string, type: string) => `state:${stateKey}:${type}:1` }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: vi.fn(), selectMaybeSingle: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun', appUrl: 'https://app.rerun.build' })) }))
vi.mock('@/lib/brand/urls', () => ({ brandAppUrl: () => 'https://app.rerun.build' }))
vi.mock('@/app/api/_services/email.service', () => ({ sendMachineDiskEmail: vi.fn(async () => ({ ok: true, id: 'mail' })) }))
vi.mock('@/app/api/_services/admin-alert.service', () => ({
    adminsToAlert: vi.fn(async () => ['admin-1']),
    resolveAlert: vi.fn(async () => {}),
    sendAlert: vi.fn(async (_supabase, _alert, adminIds: string[], send: (address: { to: string; locale: string; unsubscribeUrl: string }) => Promise<unknown>) => {
        await Promise.all(adminIds.map(() => send({ to: 'owner@example.com', locale: 'en', unsubscribeUrl: 'https://app.rerun.build/unsubscribe' })))
    }),
}))

const PRO = { id: 7, name: 'Acme', plan: 'base', subscription_status: 'active', organization_id: null, stripe_price_id: 'price_base_monthly', billing_currency: 'usd' }
const machine = (usedDiskGib: number | null, diskGib = 20, size: 'small' | 'medium' | 'large' = 'small') => ({ size, diskGib, usedDiskGib })
const supabase = {} as never
const NONE_TOLD: ReadonlySet<string> = new Set()
const NO_EMAIL: DiskEmailState = { open: false, lastEmailAt: null, legacyOpen: [] }
const NOW = new Date('2026-12-14T12:00:00.000Z')
const DAY = 24 * 60 * 60_000
const emitted = () => vi.mocked(emitWebhookEvent).mock.calls.map(([, emit, options]) => ({ type: emit.type, tier: (emit.data.machine as { threshold_percent: number }).threshold_percent, options }))

beforeEach(() => vi.clearAllMocks())

describe('planDiskWebhooks', () => {
    it('tells the highest tier reached and recovers the ones the disk went 5 points under', () => {
        expect(planDiskWebhooks(10, 20)).toEqual({ alert: null, recovered: [80, 95] })
        expect(planDiskWebhooks(16, 20)).toEqual({ alert: 80, recovered: [95] })
        expect(planDiskWebhooks(18.5, 20)).toEqual({ alert: 80, recovered: [] })
        expect(planDiskWebhooks(19, 20)).toEqual({ alert: 95, recovered: [] })
    })
})

describe('planDiskEmail', () => {
    it('mails at 90 %, once until the disk went back 5 points under', () => {
        expect(planDiskEmail(17.8, 20, NO_EMAIL, NOW)).toBeNull()
        expect(planDiskEmail(18, 20, NO_EMAIL, NOW)).toBe('send')
        expect(planDiskEmail(19, 20, { ...NO_EMAIL, open: true }, NOW)).toBeNull()
        expect(planDiskEmail(16.9, 20, { ...NO_EMAIL, open: true }, NOW)).toBe('close')
    })

    it('mails once in 30 days at most, whatever the disk did in between', () => {
        expect(planDiskEmail(19, 20, { ...NO_EMAIL, lastEmailAt: new Date(NOW.getTime() - 29 * DAY) }, NOW)).toBeNull()
        expect(planDiskEmail(19, 20, { ...NO_EMAIL, lastEmailAt: new Date(NOW.getTime() - 31 * DAY) }, NOW)).toBe('send')
    })
})

describe('alertMachineDisk', () => {
    it('mails the admins at 90 %, with the storage and the bigger machines and their prices', async () => {
        expect(await alertMachineDisk(supabase, PRO, machine(18.4), NO_EMAIL, NONE_TOLD, NOW)).toBe(true)
        expect(vi.mocked(sendAlert).mock.calls[0]![1]).toMatchObject({ key: 'workspace:7:disk:90' })
        expect(sendMachineDiskEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'owner@example.com',
                workspaceName: 'Acme',
                percent: '92%',
                usedGb: '19',
                totalGb: '20',
                grow: { storage: { gb: 50, price: '$10' }, machines: [{ size: 'medium', price: '$20' }, { size: 'large', price: '$70' }] },
                billingUrl: 'https://app.rerun.build/?workspace=7&billing=storage',
            }),
        )
    })

    it('offers only the machines bigger than the one running, at what each adds over it, and none on a lifetime plan', async () => {
        await alertMachineDisk(supabase, PRO, machine(150, 160, 'medium'), NO_EMAIL, NONE_TOLD, NOW)
        expect(sendMachineDiskEmail).toHaveBeenCalledWith(expect.objectContaining({ grow: expect.objectContaining({ machines: [{ size: 'large', price: '$50' }] }) }))
        vi.clearAllMocks()
        await alertMachineDisk(supabase, { ...PRO, plan: 'lifetime' }, machine(19), NO_EMAIL, NONE_TOLD, NOW)
        expect(sendMachineDiskEmail).toHaveBeenCalledWith(expect.objectContaining({ grow: expect.objectContaining({ machines: [] }) }))
    })

    it('offers nothing to buy to a plan that cannot buy it', async () => {
        await alertMachineDisk(supabase, { ...PRO, subscription_status: 'trialing' }, machine(19), NO_EMAIL, NONE_TOLD, NOW)
        expect(sendMachineDiskEmail).toHaveBeenCalledWith(expect.objectContaining({ grow: undefined }))
    })

    it('closes the alert once the disk went back under 85 %, and the former tiers left open', async () => {
        await alertMachineDisk(supabase, PRO, machine(14), { open: true, lastEmailAt: NOW, legacyOpen: [diskTierKey(7, 80)] }, NONE_TOLD, NOW)
        expect(vi.mocked(resolveAlert).mock.calls.map(call => call[1])).toEqual(['workspace:7:disk:80', 'workspace:7:disk:90'])
        expect(sendAlert).not.toHaveBeenCalled()
    })

    it('tells the webhooks of a tier once, whether or not an admin could be mailed, and waits for it', async () => {
        await alertMachineDisk(supabase, PRO, machine(17), NO_EMAIL, NONE_TOLD, NOW)
        expect(emitted()).toEqual([{ type: 'machine.alert', tier: 80, options: { waitForFirstAttempt: true } }])
        expect(sendAlert).not.toHaveBeenCalled()
        vi.mocked(emitWebhookEvent).mockClear()
        await alertMachineDisk(supabase, PRO, machine(17), NO_EMAIL, new Set([diskTierKey(7, 80)]), NOW)
        expect(emitted()).toEqual([])
    })

    it('tells the webhooks a tier recovered only once they were told it filled', async () => {
        await alertMachineDisk(supabase, PRO, machine(14), NO_EMAIL, NONE_TOLD, NOW)
        expect(emitted()).toEqual([])
        await alertMachineDisk(supabase, PRO, machine(14), NO_EMAIL, new Set([diskTierKey(7, 80)]), NOW)
        expect(emitted()).toEqual([{ type: 'machine.recovered', tier: 80, options: { waitForFirstAttempt: true } }])
    })

    it('sends nothing to a workspace without an admin to reach', async () => {
        vi.mocked(adminsToAlert).mockResolvedValueOnce([])
        expect(await alertMachineDisk(supabase, PRO, machine(19), NO_EMAIL, NONE_TOLD, NOW)).toBe(false)
        expect(sendMachineDiskEmail).not.toHaveBeenCalled()
    })
})

describe('sweepMachineDisks', () => {
    const incidents = (rows: { source_key: string; opened_at: string; resolved_at: string | null }[]) => rows

    it('reads every claimed machine and mails only the one past 90 %', async () => {
        vi.mocked(selectAll).mockResolvedValue({ data: [], error: null } as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: PRO, error: null } as never)
        vi.mocked(readMachineDisks).mockResolvedValue(new Map([[7, machine(19)], [8, machine(4)]]))
        expect(await sweepMachineDisks(supabase, NOW)).toEqual({ checked: 2, emailed: [7] })
        expect(sendMachineDiskEmail).toHaveBeenCalledOnce()
        expect(selectMaybeSingle).toHaveBeenCalledOnce()
        expect(readMachineDisks).toHaveBeenCalledOnce()
    })

    it('neither closes nor sends anything for a machine whose disk is unknown', async () => {
        const open = incidents([{ source_key: diskAlertKey(7), opened_at: NOW.toISOString(), resolved_at: null }])
        vi.mocked(selectAll).mockImplementation((async (_client: unknown, table: string) => ({ data: table === 'notification_incidents' ? open : [], error: null })) as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: PRO, error: null } as never)
        vi.mocked(readMachineDisks).mockResolvedValue(new Map([[7, machine(null)]]))
        expect(await sweepMachineDisks(supabase, NOW)).toEqual({ checked: 1, emailed: [] })
        expect(resolveAlert).not.toHaveBeenCalled()
        expect(emitted()).toEqual([])
    })

    it('mails again only 30 days after the last email, even once its alert was closed', async () => {
        const closedLastWeek = incidents([{ source_key: diskAlertKey(7), opened_at: new Date(NOW.getTime() - 7 * DAY).toISOString(), resolved_at: new Date(NOW.getTime() - 5 * DAY).toISOString() }])
        vi.mocked(selectAll).mockImplementation((async (_client: unknown, table: string) => ({ data: table === 'notification_incidents' ? closedLastWeek : [], error: null })) as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: PRO, error: null } as never)
        vi.mocked(readMachineDisks).mockResolvedValue(new Map([[7, machine(19)]]))
        expect(await sweepMachineDisks(supabase, NOW)).toEqual({ checked: 1, emailed: [] })
        expect(sendMachineDiskEmail).not.toHaveBeenCalled()
    })

    it('closes the alerts of a machine back under them, the former tiers included', async () => {
        const open = incidents([
            { source_key: diskAlertKey(7), opened_at: NOW.toISOString(), resolved_at: null },
            { source_key: diskTierKey(7, 95), opened_at: NOW.toISOString(), resolved_at: null },
        ])
        vi.mocked(selectAll).mockImplementation((async (_client: unknown, table: string) => ({ data: table === 'notification_incidents' ? open : [], error: null })) as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: PRO, error: null } as never)
        vi.mocked(readMachineDisks).mockResolvedValue(new Map([[7, machine(3)]]))
        expect(await sweepMachineDisks(supabase, NOW)).toEqual({ checked: 1, emailed: [] })
        expect(vi.mocked(resolveAlert).mock.calls.map(call => call[1])).toEqual(['workspace:7:disk:95', 'workspace:7:disk:90'])
    })

    it("reads the webhooks' last word per tier, and tells a machine back under it even with no alert open", async () => {
        const events = [
            { workspace_id: 7, type: 'machine.alert', dedup_key: 'state:disk-80:machine.alert:1' },
            { workspace_id: 7, type: 'machine.recovered', dedup_key: 'state:disk-80:machine.recovered:2' },
            { workspace_id: 7, type: 'machine.alert', dedup_key: 'state:disk-80:machine.alert:3' },
        ]
        vi.mocked(selectAll).mockImplementation((async (_client: unknown, table: string) => ({ data: table === 'webhook_events' ? events : [], error: null })) as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: PRO, error: null } as never)
        vi.mocked(readMachineDisks).mockResolvedValue(new Map([[7, machine(3)]]))
        await sweepMachineDisks(supabase, NOW)
        expect(emitted()).toEqual([{ type: 'machine.recovered', tier: 80, options: { waitForFirstAttempt: true } }])
        expect(resolveAlert).not.toHaveBeenCalled()
    })
})
