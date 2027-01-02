// The emails of the paying customers: the yearly price, the referral link, the quarterly review, a
// drop in use, the white label for agencies, the Trustpilot invitation. Built here, sent and recorded
// by send.ts like every other rung.
//
// No 'server-only' anywhere in the import graph, see lib/email/client.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import type { SendEmailResult } from '@/lib/email/client'
import {
    sendAgencyWhiteLabelEmail,
    sendReferralInviteEmail,
    sendSwitchToYearlyEmail,
    sendTrustpilotInviteEmail,
    sendUsageDropEmail,
    sendUsageReviewEmail,
    type UsageHighlight,
} from '@/ee/lib/email/lifecycle-emails'
import { AGENCY_CALL_URL } from '@/ee/lib/organizations/agency-call'
import { REFERRAL_MONTHS_CAP, referralLink } from '@/ee/lib/billing/referral'
import { ensureReferralCode, userById } from '@/ee/services/referral-attach.service'
import { arePaidAppsOffered, isStoragePackOffered } from '@/ee/lib/billing/plans'
import { intervalOfItems, legacyBaseDiscountCents, machineOfItems, quantitiesFromItems, stripe } from '@/ee/lib/billing/stripe'
import { addonPriceCents, currencyOf, DAY_MS, formatAmount, isWhiteLabel, STORAGE_PACK_GIB, yearlySavingPercent, type AddonKey, type Brand } from '@rerun/contracts'
import { DEFAULT_LOCALE } from '@rerun/i18n'
import { FOUNDER_SENDER } from '@rerun/cloud/senders'
import type { TeamStatus } from '@/lib/og/team-board'
import { PAID_APP_PARAM } from '@/lib/apps/types'
import { templatePitchIn } from '@/lib/templates/pitch-language'
import { recommendTemplates, type TemplateCandidate } from '@/lib/templates/recommend'
import { selectAll, selectCount, selectMany } from '@/supabase/supabase-helpers'
import { activeDaysWithin } from './activity'
import type { LifecycleSnapshot } from './decide'
import { RUN_COMPLETION_EVENTS, type WorkspaceRow } from './discovery'
import type { LifecycleRecipient } from './recipient'
import { TRUSTPILOT_ACTIVE_WINDOW_DAYS, TRUSTPILOT_QUIET_MS, USAGE_REVIEW_MONTHS, type LifecycleSequenceKey, type UsageReviewKey } from './sequences'
import { usageHighlightOf } from './usage-review'

type Client = SupabaseClient<Database>

export type CustomerEmailKey = Extract<
    LifecycleSequenceKey,
    | 'switch_to_yearly'
    | 'referral_invite'
    | 'usage_review_3m'
    | 'usage_review_6m'
    | 'usage_review_9m'
    | 'usage_review_12m'
    | 'usage_drop'
    | 'agency_white_label'
    | 'agency_cancelled'
    | 'trustpilot_invite'
>

// What send.ts has already resolved for the candidate: who it goes to, under which brand, and the
// board capture it asks for only once a case knows it sends.
export type CustomerEmailContext = {
    snapshot: LifecycleSnapshot
    workspace: WorkspaceRow | undefined
    now: Date
    recipient: LifecycleRecipient
    to: Parameters<typeof sendTrustpilotInviteEmail>[0]
    appUrl: string
    billingUrl: string
    brand: Brand
    banner: (status: TeamStatus) => Promise<string | undefined>
    // The template catalogue, read once per sweep however many emails it feeds.
    templates: () => Promise<TemplateCandidate[]>
}

type Built = { send: () => Promise<SendEmailResult> } | { skip: string }

// The usage drop counts the runs of the month, the quarterly review those of the quarter it closes.
const USAGE_DROP_RUNS_MS = 30 * 24 * 60 * 60_000
const USAGE_REVIEW_RUNS_MS = 90 * 24 * 60 * 60_000

// Rerun's page on Trustpilot, where a customer writes their review.
const TRUSTPILOT_REVIEW_URL = 'https://www.trustpilot.com/evaluate/rerun.build'

// The runs of a routine: a schedule or a trigger, never a chat.
const ROUTINE_EVENTS = ['agent.schedule.completed', 'agent.trigger.completed']

// Rerun's own pages for agencies: the white label, a call that is never required, and the Academy
// video the agency emails are built around.
const AGENCY_LINKS = {
    whiteLabel: 'https://rerun.build/white-label',
    call: AGENCY_CALL_URL,
    whiteLabelVideo: 'https://www.youtube.com/watch?v=7ej7y-Ah6h8',
    whiteLabelThumbnail: 'https://i.ytimg.com/vi/7ej7y-Ah6h8/maxresdefault.jpg',
} as const

// What switching this plan to yearly saves, read off the plan as Stripe bills it right now, for an
// email that would be false on any other: a monthly plan at list prices that renews, neither
// cancelling nor paused. A plan on an older price or a discount saves something else: no email. A
// failed read answers null too, and the email waits.
async function yearlySavingOf(subscriptionId: string | null): Promise<number | null> {
    if (!subscriptionId) return null
    try {
        const subscription = await stripe.subscriptions.retrieve(subscriptionId)
        const items = subscription.items.data
        if (subscription.status !== 'active' || subscription.cancel_at_period_end || subscription.pause_collection || intervalOfItems(items) !== 'monthly') return null
        if (subscription.discounts?.length || legacyBaseDiscountCents(subscription) !== 0) return null
        const percent = yearlySavingPercent(quantitiesFromItems(items).quantities, machineOfItems(items).size, currencyOf(subscription.currency))
        return percent > 0 ? percent : null
    } catch (err) {
        console.error('[lifecycle] could not read the subscription', subscriptionId, err)
        return null
    }
}

export async function buildCustomerEmail(supabase: Client, key: CustomerEmailKey, context: CustomerEmailContext): Promise<Built> {
    const { snapshot, workspace, now, recipient, to, appUrl, billingUrl, brand, banner, templates } = context

    switch (key) {
        case 'switch_to_yearly': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            const percent = await yearlySavingOf(workspace?.stripe_subscription_id ?? null)
            if (percent === null) return { skip: 'not a monthly plan at list prices that renews' }
            return { send: () => sendSwitchToYearlyEmail(to, { firstName: recipient.firstName, percent, activeDays: activeDaysWithin(snapshot.activeDays, now, 30), billingUrl }) }
        }

        case 'referral_invite': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            if (!snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan to take the months off' }
            const link = await referralLinkOf(snapshot.workspaceId, snapshot.userId, appUrl)
            if (!link) return { skip: 'no account to name the link after' }
            return { send: () => sendReferralInviteEmail(to, { firstName: recipient.firstName, link, cap: REFERRAL_MONTHS_CAP, referralsUrl: `${appUrl}/?billing=referrals` }) }
        }

        case 'usage_review_3m':
        case 'usage_review_6m':
        case 'usage_review_9m':
        case 'usage_review_12m': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            if (!workspace || !snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan running' }
            const lifetime = snapshot.planInterval === 'lifetime'
            const [runs, highlight, link] = await Promise.all([
                successfulRunsSince(supabase, snapshot.workspaceId, new Date(now.getTime() - USAGE_REVIEW_RUNS_MS)),
                usageHighlight(supabase, workspace, snapshot.planInterval === 'yearly'),
                // A lifetime deal earns no free months: no invoice to take them off.
                lifetime ? null : referralLinkOf(snapshot.workspaceId, snapshot.userId, appUrl),
            ])
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendUsageReviewEmail(to, key, {
                        firstName: recipient.firstName,
                        months: USAGE_REVIEW_MONTHS[key as UsageReviewKey],
                        // "0 successful runs" reads as a reproach: the line goes with nothing to count.
                        runs: runs ? runs : undefined,
                        coworkers: snapshot.agentCount > 0 ? snapshot.agentCount : undefined,
                        highlight: highlight ?? undefined,
                        actionUrl: highlight ? highlightUrl(appUrl, highlight) : appUrl,
                        referral: link ? { link, cap: REFERRAL_MONTHS_CAP } : undefined,
                        boardUrl,
                    }),
            }
        }

        case 'usage_drop': {
            if (!snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan running' }
            const answers = (workspace?.onboarding_answers ?? null) as Parameters<typeof recommendTemplates>[1]
            const [runs, catalogue, installed] = await Promise.all([successfulRunsSince(supabase, snapshot.workspaceId, new Date(now.getTime() - USAGE_DROP_RUNS_MS)), templates(), installedTemplateSlugs(supabase, snapshot.workspaceId)])
            // "One more to try" is never one the workspace already runs.
            const recommended = await recommendTemplates(
                catalogue.filter(candidate => !installed.has(candidate.slug)),
                answers,
                { appUrl, now, useModel: false },
            )
            const pick = recommended.ok ? recommended.picks[0] : undefined
            const pitch = pick && (await templatePitchIn({ title: pick.title, line: pick.line.replace(/(?<![.\s])[.\s]+$/, '') }, to.locale ?? DEFAULT_LOCALE))
            const shownRuns = runs ? runs : undefined
            if (!shownRuns && !pitch) return { skip: 'nothing to tell' }
            return { send: () => sendUsageDropEmail(to, { firstName: recipient.firstName, runs: shownRuns, idea: pick && pitch ? { ...pitch, url: pick.url } : undefined }) }
        }

        case 'agency_white_label':
        case 'agency_cancelled': {
            if (isWhiteLabel(brand)) return { skip: 'already under a brand of its own' }
            const variant = key === 'agency_white_label' ? 'intro' : 'cancelled'
            if (variant === 'cancelled' && !snapshot.subscriptionCancelAt) return { skip: 'cancellation withdrawn' }
            return { send: () => sendAgencyWhiteLabelEmail(to, { variant, firstName: recipient.firstName, videoUrl: AGENCY_LINKS.whiteLabelVideo, thumbnailUrl: AGENCY_LINKS.whiteLabelThumbnail, whiteLabelUrl: AGENCY_LINKS.whiteLabel, callUrl: AGENCY_LINKS.call }) }
        }

        case 'trustpilot_invite': {
            if (isWhiteLabel(brand)) return { skip: 'a review of Rerun has no place under another brand' }
            if (!FOUNDER_SENDER) return { skip: 'no founder writes here' }
            const [routines, failures] = await Promise.all([
                countRuns(supabase, snapshot.workspaceId, { since: new Date(now.getTime() - TRUSTPILOT_ACTIVE_WINDOW_DAYS * DAY_MS), event: ROUTINE_EVENTS, kind: 'done' }),
                countRuns(supabase, snapshot.workspaceId, { since: new Date(now.getTime() - TRUSTPILOT_QUIET_MS), event: RUN_COMPLETION_EVENTS, kind: 'error' }),
            ])
            if (routines === undefined || failures === undefined) return { skip: 'runs unknown' }
            if (!routines) return { skip: 'no routine worked lately' }
            if (failures) return { skip: 'a coworker broke this week' }
            return { send: () => sendTrustpilotInviteEmail(to, { firstName: recipient.firstName, reviewUrl: TRUSTPILOT_REVIEW_URL }) }
        }
    }
}

// The templates the workspace's coworkers were made from.
async function installedTemplateSlugs(supabase: Client, workspaceId: number): Promise<Set<string>> {
    const { data: agents } = await selectMany(supabase, 'agents', ['template_id'] as const, { workspace_id: workspaceId, template_id: { notNull: true } })
    const ids = [...new Set((agents ?? []).flatMap(agent => (agent.template_id ? [agent.template_id] : [])))]
    if (ids.length === 0) return new Set()
    const { data: rows } = await selectMany(supabase, 'templates', ['slug'] as const, { id: ids })
    return new Set((rows ?? []).map(row => row.slug))
}

// Undefined when the count cannot be read.
async function countRuns(supabase: Client, workspaceId: number, { since, event, kind }: { since: Date; event: string[]; kind: 'done' | 'error' }): Promise<number | undefined> {
    const { data, error } = await selectCount(supabase, 'notifications', { workspace_id: workspaceId, created_at: { gte: since.toISOString() }, agent_id: { notNull: true }, event, kind })
    if (error) console.error('[lifecycle] could not count the runs', workspaceId, error)
    return error || data === null ? undefined : data
}

// Undefined when the count cannot be read: the email then leaves the line out.
function successfulRunsSince(supabase: Client, workspaceId: number, since: Date): Promise<number | undefined> {
    return countRuns(supabase, workspaceId, { since, event: RUN_COMPLETION_EVENTS, kind: 'done' })
}

// The share of its disk the machine uses. Read through a dynamic import: only Rerun Cloud reads a
// machine, its module is no part of this task's static graph, and a read that fails leaves storage out.
async function diskShareOf(workspaceId: number): Promise<number | null> {
    try {
        const { readMachine } = await import('@rerun/cloud/engines')
        const machine = await readMachine(workspaceId)
        return machine?.usedDiskGib != null && machine.diskGib > 0 ? machine.usedDiskGib / machine.diskGib : null
    } catch (err) {
        console.error('[lifecycle] could not read the machine', workspaceId, err)
        return null
    }
}

async function usageHighlight(supabase: Client, workspace: WorkspaceRow, yearly: boolean): Promise<UsageHighlight | null> {
    const [diskShare, apps] = await Promise.all([diskShareOf(workspace.id), selectAll(supabase, 'workspace_apps', ['app_slug', 'slots'] as const, { workspace_id: workspace.id }, { column: 'app_slug' })])
    if (apps.error) console.error('[lifecycle] could not read the app slots', workspace.id, apps.error)
    const slotsOf = (slug: string) => (apps.data ?? []).find(row => row.app_slug === slug)?.slots ?? 0
    const kind = usageHighlightOf({
        diskShare,
        storageOffered: isStoragePackOffered(workspace),
        // An unread slot count must not offer what the workspace may already have.
        appsOffered: !apps.error && arePaidAppsOffered(workspace),
        linkedinSlots: slotsOf('linkedin'),
        whatsappSlots: slotsOf('whatsapp'),
    })
    if (!kind) return null
    const currency = currencyOf(workspace.billing_currency)
    const priceOf = (addon: AddonKey) => formatAmount(addonPriceCents(addon, yearly ? 'yearly' : 'monthly', currency), currency)
    if (kind === 'storage') return { kind, percent: Math.round((diskShare ?? 0) * 100), gb: STORAGE_PACK_GIB, price: priceOf('storage_pack'), perYear: yearly }
    return { kind, price: priceOf(kind === 'linkedin' ? 'linkedin_slot' : 'whatsapp_slot'), perYear: yearly }
}

function highlightUrl(appUrl: string, highlight: UsageHighlight): string {
    return highlight.kind === 'storage' ? `${appUrl}/?billing=storage` : `${appUrl}/?${PAID_APP_PARAM}=${highlight.kind}`
}

// The person's own link, minted now if they never opened Refer a friend: the code is named after them.
// Null when the account cannot be read or the code cannot be written: the email then goes without
// the link, or not at all when the link is the whole of it.
async function referralLinkOf(workspaceId: number, userId: string, appUrl: string): Promise<string | null> {
    try {
        const user = await userById(userId)
        if (!user) return null
        return referralLink(appUrl, await ensureReferralCode(workspaceId, user))
    } catch (err) {
        console.error('[lifecycle] could not read the referral code', workspaceId, userId, err)
        return null
    }
}
