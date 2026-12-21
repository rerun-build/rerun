import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RERUN_BRAND } from '@rerun/contracts'
import { pushWorkspaceNotice } from '@/app/api/_services/push.service'
import { sendPaymentFailedEmail } from '@/ee/lib/email/lifecycle-emails'
import { fakeSupabase, type SupabaseResult } from '@/test/supabase-fake'
import { sendPaymentFailedNotice, type DeclinedInvoice } from './payment-failed-notice'
import { reportLifecycleEmailSent } from './analytics'
import { loadRecipient } from './recipient'

vi.mock('@/ee/lib/email/lifecycle-emails', () => ({ sendPaymentFailedEmail: vi.fn() }))
vi.mock('@/app/api/_services/push.service', () => ({ pushWorkspaceNotice: vi.fn(async () => true) }))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))
vi.mock('./recipient', () => ({ loadRecipient: vi.fn() }))
vi.mock('./analytics', () => ({ reportLifecycleEmailSent: vi.fn() }))
vi.mock('@/lib/email/board-banner', () => ({ BANNER_WARM_INLINE_MS: 0, alertBanner: vi.fn(async () => 'https://app.rerun.build/og/board?sig=banner') }))

type Tables = { workspaces?: SupabaseResult; workspace_members?: SupabaseResult; lifecycle_emails?: SupabaseResult }

const NOW = new Date('2026-10-05T06:10:00.000Z')
const INVOICE: DeclinedInvoice = { id: 'in_1', amountDueCents: 1762, currency: 'usd', hostedUrl: 'https://pay.stripe.test/in_1', firstCharge: false }

function database(overrides: Tables = {}) {
    const tables: Tables = {
        workspaces: { data: { id: 1, name: 'Acme', trial_ends_at: '2026-06-30T00:00:00Z', first_paid_at: '2026-07-05T06:10:00.000Z' } },
        workspace_members: { data: [{ user_id: 'owner', role: 'admin' }] },
        lifecycle_emails: {},
        ...overrides,
    }
    return fakeSupabase(table => tables[table as keyof Tables])
}

describe('sendPaymentFailedNotice', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(loadRecipient).mockResolvedValue({ email: 'owner@example.com', firstName: null })
        vi.mocked(sendPaymentFailedEmail).mockResolvedValue({ ok: true, id: 'email_1' })
    })

    it('sends the amount, the invoice link and when the coworkers stop, with no opt-out', async () => {
        // Paying for three months: five days before the pause.
        const db = database()

        await sendPaymentFailedNotice(db.client, 1, INVOICE, NOW)

        expect(sendPaymentFailedEmail).toHaveBeenCalledWith(
            { to: 'owner@example.com', unsubscribeUrl: null, locale: 'en', brand: RERUN_BRAND },
            { workspaceName: 'Acme', amountLabel: '$17.62', pausedLabel: '10 October, 06:10 UTC', pausedInDays: 5, firstCharge: false, billingUrl: 'https://pay.stripe.test/in_1', boardUrl: 'https://app.rerun.build/og/board?sig=banner' },
        )
        expect(db.writes('lifecycle_emails')[0].payload).toMatchObject({ user_id: 'owner', workspace_id: 1, sequence_key: 'payment_failed', status: 'sent', metadata: { invoice_id: 'in_1' } })
    })

    it("leaves a trial's first charge to the trial_ended email", async () => {
        const db = database()

        await sendPaymentFailedNotice(db.client, 1, { ...INVOICE, firstCharge: true }, NOW)

        expect(sendPaymentFailedEmail).not.toHaveBeenCalled()
        expect(db.writes('lifecycle_emails')).toEqual([])
    })

    it('writes to every admin', async () => {
        const db = database({ workspace_members: { data: [{ user_id: 'owner', role: 'admin' }, { user_id: 'second', role: 'admin' }] } })

        await sendPaymentFailedNotice(db.client, 1, INVOICE, NOW)

        expect(sendPaymentFailedEmail).toHaveBeenCalledTimes(2)
        expect(db.writes('lifecycle_emails').map(write => (write.payload as { user_id: string }).user_id)).toEqual(['owner', 'second'])
    })

    it('writes to the roles that pay, never to a member whose role does not', async () => {
        const billing = { id: 'role-billing', kind: 'default', permissions: ['workspace.usage', 'workspace.billing'] }
        const db = database({ workspace_members: { data: [{ user_id: 'owner', role: 'admin' }, { user_id: 'teammate', role: 'member' }, { user_id: 'accountant', role: 'member', roleRow: billing }] } })

        await sendPaymentFailedNotice(db.client, 1, INVOICE, NOW)

        expect(db.writes('lifecycle_emails').map(write => (write.payload as { user_id: string }).user_id)).toEqual(['owner', 'accountant'])
    })

    it('emails a first charge no trial_ended email would ever follow', async () => {
        const db = database({ workspaces: { data: { id: 1, name: 'Acme', trial_ends_at: null } } })

        await sendPaymentFailedNotice(db.client, 1, { ...INVOICE, firstCharge: true }, NOW)

        expect(sendPaymentFailedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ firstCharge: true, pausedLabel: '6 October, 06:10 UTC', pausedInDays: 1 }))
    })

    it('rings the phone of each admin who runs the mobile app, with the day of the pause, the link left to the email', async () => {
        await sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)

        expect(pushWorkspaceNotice).toHaveBeenCalledWith(expect.anything(), { workspaceId: 1, userId: 'owner', title: "Your Rerun payment didn't go through", body: 'Update your card before 10 October to keep your coworkers running. The link is in our email.' })
    })

    it('rings the phone of an admin who has no address to write to, and of one whose email failed', async () => {
        vi.mocked(loadRecipient).mockResolvedValue(null)
        await sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)
        expect(sendPaymentFailedEmail).not.toHaveBeenCalled()
        expect(pushWorkspaceNotice).toHaveBeenCalledTimes(1)

        vi.mocked(loadRecipient).mockResolvedValue({ email: 'owner@example.com', firstName: null })
        vi.mocked(sendPaymentFailedEmail).mockRejectedValue(new Error('resend down'))
        await sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)
        expect(pushWorkspaceNotice).toHaveBeenCalledTimes(2)
    })

    it('still emails when the push fails', async () => {
        vi.mocked(pushWorkspaceNotice).mockRejectedValueOnce(new Error('push down'))
        await sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)
        expect(sendPaymentFailedEmail).toHaveBeenCalledTimes(1)
    })

    it("rings no phone for a trial's first charge, left to the trial_ended email", async () => {
        await sendPaymentFailedNotice(database().client, 1, { ...INVOICE, firstCharge: true }, NOW)
        expect(pushWorkspaceNotice).not.toHaveBeenCalled()
    })

    it('falls back to the billing dialog when Stripe gave no hosted page', async () => {
        await sendPaymentFailedNotice(database().client, 1, { ...INVOICE, hostedUrl: null }, NOW)

        expect(sendPaymentFailedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ billingUrl: expect.stringMatching(/\/\?workspace=1&billing=1$/) }))
    })

    it('records a failed delivery as failed', async () => {
        const db = database()
        vi.mocked(sendPaymentFailedEmail).mockResolvedValue({ ok: false, error: 'bounced' })

        await sendPaymentFailedNotice(db.client, 1, INVOICE, NOW)

        expect(db.writes('lifecycle_emails')[0].payload).toMatchObject({ status: 'failed' })
        expect(reportLifecycleEmailSent).not.toHaveBeenCalled()
    })

    it('reports each email that left to PostHog, like the sweep does', async () => {
        await sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)

        expect(reportLifecycleEmailSent).toHaveBeenCalledWith('owner@example.com', 'payment_failed', 'email_1', 1)
    })

    it('skips a workspace an organization runs, whose card it is not', async () => {
        const db = database({ workspaces: { data: { id: 1, name: 'Acme', organization_id: 'org-nordlys' } } })
        await sendPaymentFailedNotice(db.client, 1, INVOICE, NOW)
        expect(sendPaymentFailedEmail).not.toHaveBeenCalled()
    })

    it('never throws into the webhook', async () => {
        vi.mocked(sendPaymentFailedEmail).mockRejectedValue(new Error('resend down'))

        await expect(sendPaymentFailedNotice(database().client, 1, INVOICE, NOW)).resolves.toBeUndefined()
    })

    it('names the store a plan is paid again in, by push only: the store emails its own notice', async () => {
        const db = database({ workspaces: { data: { id: 1, name: 'Acme', trial_ends_at: '2026-06-30T00:00:00Z', first_paid_at: '2026-07-05T06:10:00.000Z', billing_provider: 'apple' } } })

        await sendPaymentFailedNotice(db.client, 1, { ...INVOICE, hostedUrl: null }, NOW)

        expect(sendPaymentFailedEmail).not.toHaveBeenCalled()
        expect(pushWorkspaceNotice).toHaveBeenCalledWith(expect.anything(), { workspaceId: 1, userId: 'owner', title: "Your Rerun payment didn't go through", body: 'Update your payment method in the App Store before 10 October to keep your coworkers running.' })
    })
})
