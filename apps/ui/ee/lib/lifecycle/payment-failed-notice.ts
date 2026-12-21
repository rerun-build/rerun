// The notice the sweeper does not own. A declined charge leaves the workspace a few days before the
// teardown pauses it (a day for a first charge, up to a week for a customer who has paid for months),
// and those days only count if the owner hears about it the minute they start.
//
// No 'server-only', for the same reason as trial-receipt.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import { membersWithPermission } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { alertBanner, BANNER_WARM_INLINE_MS } from '@/lib/email/board-banner'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { emailDateLabel, emailTimeLabel } from '@/lib/email/date-labels'
import { translatorFor } from '@/lib/i18n/server-translator'
import { pushWorkspaceNotice } from '@/app/api/_services/push.service'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { sendPaymentFailedEmail } from '@/ee/lib/email/lifecycle-emails'
import { paymentFailedGraceDays, paymentFailedPauseAt } from '@/ee/lib/billing/grace'
import { causeAlertBoard } from '@/lib/og/alert-crew'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { selectSingle } from '@/supabase/supabase-helpers'
import { formatAmount, isStoreProvider, type Brand, type StoreProvider } from '@rerun/contracts'
import type { Locale } from '@rerun/i18n'
import { loadRecipient } from './recipient'
import { reportLifecycleEmailSent } from './analytics'
import { recordLifecycleEmail } from './store'

const SEQUENCE_KEY = 'payment_failed' as const

export type DeclinedInvoice = {
    id: string | null
    amountDueCents: number
    currency: string
    hostedUrl: string | null
    // Never charged before. After a trial its email is `trial_ended`, which the sweeper sends with what
    // the trial produced, so nothing leaves from here.
    firstCharge: boolean
}

type NoticeWorkspace = { id: number; name: string | null; first_paid_at: string | null }

function pauseOf(workspace: NoticeWorkspace, now: Date) {
    const grace = { declinedAt: now, firstPaidAt: workspace.first_paid_at ? new Date(workspace.first_paid_at) : null, everPaid: !!workspace.first_paid_at }
    return { pausedAt: paymentFailedPauseAt(grace), pausedInDays: paymentFailedGraceDays(grace) }
}

// The phone that has the mobile app rings: the app has no payment screen, the link stays in the email.
// On its own, whatever becomes of the email: an account born from a phone number has no address. A plan
// a store bills is paid again in that store, which the push names.
async function pushAdmin(supabase: SupabaseClient<Database>, workspace: NoticeWorkspace, brand: Brand, userId: string, locale: Locale, now: Date, store: StoreProvider | null = null): Promise<void> {
    try {
        const t = await translatorFor(locale, 'push.paymentFailed', brand.name)
        const date = emailDateLabel(pauseOf(workspace, now).pausedAt, locale)
        await pushWorkspaceNotice(supabase, { workspaceId: workspace.id, userId, title: t('title'), body: store ? t('storeBody', { date, store }) : t('body', { date }) })
    } catch (err) {
        console.error('[lifecycle] payment failed push failed', err)
    }
}

async function tellAdmin(supabase: SupabaseClient<Database>, workspace: NoticeWorkspace, brand: Brand, boardUrl: string | undefined, userId: string, invoice: DeclinedInvoice, now: Date): Promise<void> {
    const locale = await recipientLocale(supabase, userId, workspace.id)
    await pushAdmin(supabase, workspace, brand, userId, locale, now)

    const recipient = await loadRecipient(supabase, userId)
    if (!recipient) return

    const { pausedAt, pausedInDays } = pauseOf(workspace, now)
    const result = await sendPaymentFailedEmail(
        { to: recipient.email, unsubscribeUrl: null, locale, brand },
        {
            workspaceName: workspace.name,
            amountLabel: invoice.amountDueCents > 0 ? formatAmount(invoice.amountDueCents, invoice.currency) : undefined,
            pausedLabel: emailTimeLabel(pausedAt, locale),
            pausedInDays,
            firstCharge: invoice.firstCharge,
            billingUrl: invoice.hostedUrl ?? `${brandAppUrl(brand)}/?${WORKSPACE_PARAM}=${workspace.id}&billing=1`,
            boardUrl,
        },
    )
    await recordLifecycleEmail(supabase, { sequenceKey: SEQUENCE_KEY, userId, workspaceId: workspace.id, agentId: null }, result.ok ? 'sent' : 'failed', { invoice_id: invoice.id })
    if (result.ok && !result.skipped) await reportLifecycleEmailSent(recipient.email, SEQUENCE_KEY, result.id, workspace.id)
}

// The store emails its subscriber about a declined renewal itself, and the payment is fixed there: no
// email of ours with a link to the web's billing, only the push that names the store.
async function pushStoreAdmins(supabase: SupabaseClient<Database>, workspace: NoticeWorkspace, store: StoreProvider, payers: string[], now: Date): Promise<void> {
    const brand = await workspaceBrand(workspace.id)
    await Promise.all(payers.map(async userId => pushAdmin(supabase, workspace, brand, userId, await recipientLocale(supabase, userId, workspace.id), now, store)))
}

async function tellAdmins(supabase: SupabaseClient<Database>, workspace: NoticeWorkspace & { billing_provider: string | null }, invoice: DeclinedInvoice, now: Date): Promise<void> {
    const payers = await membersWithPermission(supabase, workspace.id, 'workspace.billing')
    if (!payers.length) return
    if (isStoreProvider(workspace.billing_provider)) return pushStoreAdmins(supabase, workspace, workspace.billing_provider, payers, now)
    const brand = await workspaceBrand(workspace.id)
    const boardUrl = await alertBanner(causeAlertBoard(supabase, workspace.id, 'payment'), BANNER_WARM_INLINE_MS, brand)
    const results = await Promise.allSettled(payers.map(userId => tellAdmin(supabase, workspace, brand, boardUrl, userId, invoice, now)))
    for (const result of results) if (result.status === 'rejected') console.error('[lifecycle] payment failed email failed', result.reason)
}

/**
 * Says that a charge was declined and when the workspace is paused, to its admins by email, and to
 * the phones of those who run the mobile app: the link to pay lives in the email, since the app has
 * no payment screen. Mandatory, like every
 * end-of-access notice: no preference is read and no unsubscribe link travels with the email.
 *
 * The caller sends it for the first declined attempt only. There is no unique index behind this
 * sequence, because a workspace can miss a renewal more than once in its life; the row is the trace.
 */
export async function sendPaymentFailedNotice(supabase: SupabaseClient<Database>, workspaceId: number, invoice: DeclinedInvoice, now: Date = new Date()): Promise<void> {
    try {
        const { data: workspace } = await selectSingle(supabase, 'workspaces', ['id', 'name', 'trial_ends_at', 'organization_id', 'first_paid_at', 'billing_provider'] as const, { id: workspaceId })
        if (!workspace || isManagedWorkspace(workspace)) return
        // The first charge of a trial declined is told by the trial's own end email (trial_ended).
        if (invoice.firstCharge && workspace.trial_ends_at) return
        await tellAdmins(supabase, workspace, invoice, now)
    } catch (err) {
        // A notice is never worth failing a Stripe webhook over.
        console.error('[lifecycle] payment failed notice failed', err)
    }
}
