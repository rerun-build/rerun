import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addonPriceCents, currencyOf, formatAmount, machinePriceCents, MACHINE_SIZES, PAID_MACHINE_SIZES, STORAGE_PACK_GIB, type BillingInterval, type MachineReading } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { readMachine } from '@rerun/cloud/engines'

import type { Database } from '@/app/api/database.types'
import { adminsToAlert, resolveAlert, sendAlert, type AdminAlert } from '@/app/api/_services/admin-alert.service'
import { sendMachineDiskEmail } from '@/app/api/_services/email.service'
import type { MachineDiskGrowth } from '@rerun/emails'
import { isLifetimePlan, isStoragePackOffered } from '@/ee/lib/billing/plans'
import { isYearlyBasePriceId } from '@/ee/lib/billing/stripe'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { emitWebhookEvent, stateDedupKey } from '@/lib/webhooks/emit'

type Client = SupabaseClient<Database>

// The webhooks hear of a disk at two thresholds, 80 % then 95 %, each once per crossing: what they
// are told is part of the public API (`threshold_percent`). The admins get one email, at 90 %, and
// one per 30 days at most whatever the disk does: an email at every crossing taught them to ignore it.
const DISK_WEBHOOK_TIERS = [80, 95] as const
export type DiskWebhookTier = (typeof DISK_WEBHOOK_TIERS)[number]

const DISK_EMAIL_PERCENT = 90
const DISK_EMAIL_EVERY_MS = 30 * 24 * 60 * 60_000

// A threshold is closed once the disk has gone back this far under it, so a disk hovering on it
// tells once rather than at every sweep.
const REARM_POINTS = 5

// The key of the admins' alert. The tiers of the webhooks keep keys of their own in `toldWebhooks`.
export const diskAlertKey = (workspaceId: number): string => `workspace:${workspaceId}:disk:${DISK_EMAIL_PERCENT}`
export const diskTierKey = (workspaceId: number, tier: DiskWebhookTier): string => `workspace:${workspaceId}:disk:${tier}`

// Every alert of a disk, the email's and the ones the 80 % and 95 % emails left open before them.
const DISK_ALERT_KEYS = 'workspace:%:disk:%'

export type DiskWebhookPlan = { alert: DiskWebhookTier | null; recovered: DiskWebhookTier[] }

// The highest tier reached is the one told; a tier the disk went 5 points under is recovered.
export function planDiskWebhooks(usedDiskGib: number, diskGib: number): DiskWebhookPlan {
    const percent = (usedDiskGib / diskGib) * 100
    return { alert: DISK_WEBHOOK_TIERS.filter(tier => percent >= tier).at(-1) ?? null, recovered: DISK_WEBHOOK_TIERS.filter(tier => percent < tier - REARM_POINTS) }
}

// What the sweep knows of the admins' alert of one workspace: whether it is open, and when its
// last email left. The alerts of the former tiers are listed to be closed.
export type DiskEmailState = { open: boolean; lastEmailAt: Date | null; legacyOpen: string[] }

export function planDiskEmail(usedDiskGib: number, diskGib: number, state: DiskEmailState, now: Date): 'send' | 'close' | null {
    const percent = (usedDiskGib / diskGib) * 100
    if (percent < DISK_EMAIL_PERCENT - REARM_POINTS) return state.open ? 'close' : null
    if (percent < DISK_EMAIL_PERCENT || state.open) return null
    if (state.lastEmailAt && now.getTime() - state.lastEmailAt.getTime() < DISK_EMAIL_EVERY_MS) return null
    return 'send'
}

type DiskWorkspace = { id: number; name: string | null; plan: string | null; subscription_status: string | null; organization_id: string | null; stripe_price_id: string | null; billing_currency: string }

// The ways to grow a workspace that can buy them: storage, then each bigger machine, each at what it
// adds to this plan a month: over the machine it runs now, and brought back to a month on a yearly plan.
function growOptions(workspace: DiskWorkspace, machine: MachineReading, locale: string): MachineDiskGrowth | undefined {
    if (!isStoragePackOffered(workspace)) return undefined
    const interval: BillingInterval = isYearlyBasePriceId(workspace.stripe_price_id) ? 'yearly' : 'monthly'
    const currency = currencyOf(workspace.billing_currency)
    const perMonth = (cents: number) => (interval === 'yearly' ? Math.round(cents / 12) : cents)
    const price = (cents: number) => formatAmount(perMonth(cents), currency, locale)
    const sizes = isLifetimePlan(workspace) ? [] : PAID_MACHINE_SIZES.filter(size => MACHINE_SIZES.indexOf(size) > MACHINE_SIZES.indexOf(machine.size))
    return {
        storage: { gb: STORAGE_PACK_GIB, price: price(addonPriceCents('storage_pack', interval, currency)) },
        machines: sizes.map(size => ({ size, price: price(machinePriceCents(size, interval, currency) - machinePriceCents(machine.size, interval, currency)) })),
    }
}

// `toldWebhooks`: the tiers whose last webhook event was an alert, read by `diskTierKey`. The webhooks
// keep their own account rather than the admins' alert, which stays closed when nobody can be mailed.
export async function alertMachineDisk(supabase: Client, workspace: DiskWorkspace, machine: MachineReading, emailState: DiskEmailState, toldWebhooks: ReadonlySet<string>, now = new Date()): Promise<boolean> {
    if (machine.usedDiskGib === null || machine.diskGib <= 0) return false
    const webhooks = planDiskWebhooks(machine.usedDiskGib, machine.diskGib)
    for (const tier of webhooks.recovered) if (toldWebhooks.has(diskTierKey(workspace.id, tier))) await emitDiskEvent(workspace.id, 'machine.recovered', tier, machine)
    if (webhooks.alert && !toldWebhooks.has(diskTierKey(workspace.id, webhooks.alert))) await emitDiskEvent(workspace.id, 'machine.alert', webhooks.alert, machine)

    for (const key of emailState.legacyOpen) await resolveAlert(supabase, key)
    const email = planDiskEmail(machine.usedDiskGib, machine.diskGib, emailState, now)
    if (email === 'close') await resolveAlert(supabase, diskAlertKey(workspace.id))
    if (email !== 'send') return false

    const brand = await workspaceBrand(workspace.id)
    const alert: AdminAlert = { workspaceId: workspace.id, permission: 'workspace.machine', key: diskAlertKey(workspace.id), brand }
    const adminIds = await adminsToAlert(supabase, alert)
    if (!adminIds.length) return false
    const billingUrl = `${brandAppUrl(brand)}/?${WORKSPACE_PARAM}=${workspace.id}&billing=storage`
    const { usedDiskGib, diskGib } = machine
    await sendAlert(supabase, alert, adminIds, ({ to, locale, unsubscribeUrl }) =>
        sendMachineDiskEmail({
            to,
            workspaceName: workspace.name,
            percent: formatNumber(Math.min(usedDiskGib / diskGib, 1), locale, { style: 'percent', maximumFractionDigits: 0 }),
            usedGb: formatNumber(Math.ceil(usedDiskGib), locale),
            totalGb: formatNumber(diskGib, locale),
            grow: growOptions(workspace, machine, locale),
            billingUrl,
            unsubscribeUrl,
            locale,
            brand,
        }),
    )
    return true
}

const diskStateKey = (tier: DiskWebhookTier) => `disk-${tier}`

// Waited for: the sweep is a task, whose process may stop as soon as it returns.
function emitDiskEvent(workspaceId: number, type: 'machine.alert' | 'machine.recovered', tier: DiskWebhookTier, machine: MachineReading): Promise<void> {
    return emitWebhookEvent(
        workspaceId,
        { type, dedupKey: stateDedupKey(diskStateKey(tier), type), data: { machine: { kind: 'disk', threshold_percent: tier, used_gib: machine.usedDiskGib, total_gib: machine.diskGib } } },
        { waitForFirstAttempt: true },
    )
}

// One read per sweep: the last disk event each workspace's webhooks got, tier by tier.
async function diskAlertsToldToWebhooks(supabase: Client): Promise<Set<string>> {
    const { data, error } = await selectAll(supabase, 'webhook_events', ['workspace_id', 'type', 'dedup_key'] as const, { type: ['machine.alert', 'machine.recovered'] }, { column: 'created_at', ascending: true })
    if (error) throw new Error(error.message)
    const told = new Set<string>()
    for (const event of data) {
        const tier = DISK_WEBHOOK_TIERS.find(candidate => event.dedup_key.startsWith(`state:${diskStateKey(candidate)}:`))
        if (!tier) continue
        const key = diskTierKey(event.workspace_id, tier)
        if (event.type === 'machine.alert') told.add(key)
        else told.delete(key)
    }
    return told
}

export type DiskSweep = { checked: number; emailed: number[] }

// The admins' alert of each workspace, read once per sweep: open or not, when it last mailed, and
// the alerts of the former 80 % and 95 % emails still open, to close.
async function diskEmailStates(supabase: Client): Promise<Map<number, DiskEmailState>> {
    const { data, error } = await selectAll(supabase, 'notification_incidents', ['source_key', 'opened_at', 'resolved_at'] as const, { source_key: { like: DISK_ALERT_KEYS } }, { column: 'opened_at' })
    if (error) throw new Error(error.message)
    const states = new Map<number, DiskEmailState>()
    for (const incident of data) {
        const match = /^workspace:(\d+):disk:(\d+)$/.exec(incident.source_key)
        if (!match) continue
        const workspaceId = Number(match[1])
        const state = states.get(workspaceId) ?? { open: false, lastEmailAt: null, legacyOpen: [] }
        if (incident.source_key === diskAlertKey(workspaceId)) {
            const openedAt = new Date(incident.opened_at)
            if (!state.lastEmailAt || openedAt > state.lastEmailAt) state.lastEmailAt = openedAt
            if (!incident.resolved_at) state.open = true
        } else if (!incident.resolved_at && !state.legacyOpen.includes(incident.source_key)) {
            state.legacyOpen.push(incident.source_key)
        }
        states.set(workspaceId, state)
    }
    return states
}

const NO_EMAIL_YET: DiskEmailState = { open: false, lastEmailAt: null, legacyOpen: [] }

// Every claimed machine, from the disk it last reported. A self-hosted install has no reading
// (readMachine), so nothing is ever sent there.
export async function sweepMachineDisks(supabase: Client, now = new Date()): Promise<DiskSweep> {
    const { data: boxes, error } = await selectAll(supabase, 'engine_pool', ['claimed_by_workspace_id'] as const, { status: 'claimed', claimed_by_workspace_id: { notNull: true } })
    if (error) throw new Error(error.message)
    const [emailStates, toldWebhooks] = await Promise.all([diskEmailStates(supabase), diskAlertsToldToWebhooks(supabase)])
    const workspaceIds = [...new Set(boxes.map(box => box.claimed_by_workspace_id).filter((id): id is number => id !== null))]
    const sweep: DiskSweep = { checked: 0, emailed: [] }
    for (const workspaceId of workspaceIds) {
        try {
            const machine = await readMachine(workspaceId)
            if (!machine) continue
            sweep.checked += 1
            const emailState = emailStates.get(workspaceId) ?? NO_EMAIL_YET
            const quiet = machine.usedDiskGib === null || (machine.usedDiskGib / machine.diskGib) * 100 < DISK_WEBHOOK_TIERS[0] - REARM_POINTS
            if (quiet && !emailState.open && !emailState.legacyOpen.length && !DISK_WEBHOOK_TIERS.some(tier => toldWebhooks.has(diskTierKey(workspaceId, tier)))) continue
            const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['id', 'name', 'plan', 'subscription_status', 'organization_id', 'stripe_price_id', 'billing_currency'] as const, { id: workspaceId })
            if (!workspace) continue
            if (await alertMachineDisk(supabase, workspace, machine, emailState, toldWebhooks, now)) sweep.emailed.push(workspaceId)
        } catch (err) {
            console.error('[machine-disk] alert failed', workspaceId, err)
        }
    }
    return sweep
}
