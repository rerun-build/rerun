import { beforeEach, describe, expect, it, vi } from 'vitest'
import { planPriceCents, ZERO_QUANTITIES } from '@rerun/contracts'
import type Stripe from 'stripe'

const mocks = vi.hoisted(() => ({
    report: vi.fn(),
    listInvoices: vi.fn(),
    subscriptionOfInvoice: vi.fn(),
    findWorkspaceId: vi.fn(),
    paidPlanInvoiceWorkspace: vi.fn(),
    resolveWorkspaceOwner: vi.fn(),
    accountEmail: vi.fn(),
}))

vi.mock('@/lib/ads/server-conversions', () => ({ reportStoredConversion: mocks.report }))
vi.mock('@/ee/lib/billing/stripe', () => ({ stripe: { invoices: { list: mocks.listInvoices } }, subscriptionOfInvoice: mocks.subscriptionOfInvoice }))
vi.mock('./billing/webhooks', () => ({ findWorkspaceId: mocks.findWorkspaceId, paidPlanInvoiceWorkspace: mocks.paidPlanInvoiceWorkspace }))
vi.mock('@/app/api/_services/workspace-owner.service', () => ({ resolveWorkspaceOwner: mocks.resolveWorkspaceOwner }))
vi.mock('@/lib/auth/account-email', () => ({ accountEmail: mocks.accountEmail }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))

import { reportOrganizationPaymentAdConversions, reportPlanPaymentAdConversions, reportPlanTrialAdConversion } from './billing-ad-conversions.service'

const owner = { id: 'user-1', email: 'ada@example.com' }
const planSubscription = { id: 'sub_1', status: 'trialing', metadata: { workspace_id: '7' }, items: { data: [] } } as unknown as Stripe.Subscription
const invoice = (id: string, amountPaid: number, created: number) => ({ id, amount_paid: amountPaid, created }) as Stripe.Invoice

beforeEach(() => {
    vi.resetAllMocks()
    mocks.findWorkspaceId.mockResolvedValue(7)
    mocks.resolveWorkspaceOwner.mockResolvedValue({ userId: owner.id, email: owner.email })
    mocks.report.mockResolvedValue(true)
})

describe('reportPlanTrialAdConversion', () => {
    it('reports a trial under the base plan it turns into', async () => {
        await reportPlanTrialAdConversion(planSubscription)
        expect(mocks.report).toHaveBeenCalledWith(owner, { event: 'StartTrial', eventId: 'trial_sub_1', value: planPriceCents(ZERO_QUANTITIES, 'monthly') / 100, currency: 'USD' })
    })

    it('reports nothing for a subscription that is not on its trial', async () => {
        await reportPlanTrialAdConversion({ ...planSubscription, status: 'canceled' } as Stripe.Subscription)
        expect(mocks.report).not.toHaveBeenCalled()
    })
})

describe('reportPlanPaymentAdConversions', () => {
    it('reports the first charge as the subscription and as a purchase, in dollars', async () => {
        const first = invoice('in_1', 2900, 100)
        mocks.paidPlanInvoiceWorkspace.mockResolvedValue({ workspaceId: 7, subscription: planSubscription })
        mocks.listInvoices.mockResolvedValue({ data: [invoice('in_0', 0, 50), first] })

        await reportPlanPaymentAdConversions(first)

        expect(mocks.report).toHaveBeenCalledWith(owner, { event: 'Purchase', eventId: 'inv_in_1', value: 29, currency: 'USD' })
        expect(mocks.report).toHaveBeenCalledWith(owner, { event: 'Subscribe', eventId: 'sub_sub_1', value: 29, currency: 'USD' })
    })

    it('reports a renewal as a purchase only', async () => {
        const renewal = invoice('in_2', 2900, 200)
        mocks.paidPlanInvoiceWorkspace.mockResolvedValue({ workspaceId: 7, subscription: planSubscription })
        mocks.listInvoices.mockResolvedValue({ data: [renewal, invoice('in_1', 2900, 100)] })

        await reportPlanPaymentAdConversions(renewal)

        expect(mocks.report).toHaveBeenCalledTimes(1)
        expect(mocks.report).toHaveBeenCalledWith(owner, expect.objectContaining({ event: 'Purchase', eventId: 'inv_in_2' }))
    })

    it('reports the first invoice after a change of currency as a purchase, not as a new subscription', async () => {
        const inEuros = { ...invoice('in_3', 2700, 300), currency: 'eur' } as Stripe.Invoice
        mocks.paidPlanInvoiceWorkspace.mockResolvedValue({ workspaceId: 7, subscription: { ...planSubscription, id: 'sub_2', metadata: { workspace_id: '7', already_billed: 'true' } } })

        await reportPlanPaymentAdConversions(inEuros)

        expect(mocks.report).toHaveBeenCalledExactlyOnceWith(owner, { event: 'Purchase', eventId: 'inv_in_3', value: 27, currency: 'EUR' })
    })

    it('asks Stripe nothing more for an account whose click was never kept', async () => {
        mocks.paidPlanInvoiceWorkspace.mockResolvedValue({ workspaceId: 7, subscription: planSubscription })
        mocks.report.mockResolvedValue(false)

        await reportPlanPaymentAdConversions(invoice('in_1', 2900, 100))

        expect(mocks.report).toHaveBeenCalledTimes(1)
        expect(mocks.listInvoices).not.toHaveBeenCalled()
    })

    it('reports nothing for an invoice that charged no plan', async () => {
        mocks.paidPlanInvoiceWorkspace.mockResolvedValue(null)
        await reportPlanPaymentAdConversions(invoice('in_3', 0, 300))
        expect(mocks.report).not.toHaveBeenCalled()
    })

    it('swallows a failure, so the webhook is never retried for the ads', async () => {
        mocks.paidPlanInvoiceWorkspace.mockRejectedValue(new Error('stripe down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await expect(reportPlanPaymentAdConversions(invoice('in_4', 2900, 400))).resolves.toBeUndefined()
    })
})

describe('reportOrganizationPaymentAdConversions', () => {
    it('reports the payment of an organization under the account that opened it', async () => {
        const paid = invoice('in_9', 49000, 100)
        mocks.subscriptionOfInvoice.mockResolvedValue({ id: 'sub_org', metadata: { kind: 'organization_subscription', user_id: 'user-2', name: 'Acme', slug: 'acme', terms_version: 'v1', workspaces: '10' }, items: { data: [] } })
        mocks.accountEmail.mockResolvedValue('agency@example.com')
        mocks.listInvoices.mockResolvedValue({ data: [paid] })

        await reportOrganizationPaymentAdConversions(paid)

        const agency = { id: 'user-2', email: 'agency@example.com' }
        expect(mocks.report).toHaveBeenCalledWith(agency, { event: 'Purchase', eventId: 'inv_in_9', value: 490, currency: 'USD' })
        expect(mocks.report).toHaveBeenCalledWith(agency, { event: 'Subscribe', eventId: 'sub_sub_org', value: 490, currency: 'USD' })
    })
})
