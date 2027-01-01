import { describe, expect, it } from 'vitest'

import { deletionDayOf, isPlanNotStarted, organizationBillingStatus, organizationCheckoutMetadata, PRO_APP_ITEM_KIND, readOrganizationCheckoutMetadata, retentionDaysOf, seatsOfSubscription } from './white-label'

describe('organizationBillingStatus', () => {
    const paying = { stripe_subscription_id: 'sub_1', subscription_status: 'active', cancel_at: null, ended_at: null, trial_ends_at: null, trial_converted_at: null }
    const trial = { trial_ends_at: '2026-12-19' }

    it.each([
        [{}, 'active'],
        [{ cancel_at: '2027-01-01' }, 'canceling'],
        [{ subscription_status: 'past_due' }, 'past_due'],
        [{ subscription_status: 'unpaid' }, 'ended'],
        [{ subscription_status: 'canceled', ended_at: '2026-12-01' }, 'ended'],
        [{ subscription_status: 'active', ended_at: '2026-12-01' }, 'ended'],
        [{ ...trial, subscription_status: 'trialing' }, 'trialing'],
        [{ ...trial, subscription_status: 'trialing', cancel_at: '2026-12-19' }, 'canceling'],
        [{ stripe_subscription_id: null, subscription_status: null }, 'notStarted'],
        [{ ...trial, subscription_status: 'past_due', ended_at: '2026-12-19' }, 'paymentDue'],
        [{ ...trial, subscription_status: 'unpaid', ended_at: '2026-12-19' }, 'ended'],
        [{ ...trial, trial_converted_at: '2026-12-19', subscription_status: 'past_due' }, 'past_due'],
    ])('%j is %s', (row, status) => {
        expect(organizationBillingStatus({ ...paying, ...row })).toBe(status)
    })

    it('never says that of an organization its team bills by hand', () => {
        const opened = { ...paying, stripe_subscription_id: null, subscription_status: null }
        expect(isPlanNotStarted({ ...opened, billing: 'stripe' })).toBe(true)
        expect(isPlanNotStarted({ ...opened, billing: 'manual' })).toBe(false)
        expect(isPlanNotStarted({ ...opened, billing: 'stripe', ended_at: '2026-12-01' })).toBe(false)
    })
})

describe('how long an ended organization is kept', () => {
    it.each([
        [{ trial_ends_at: null, trial_converted_at: null }, 90],
        [{ trial_ends_at: '2026-12-19', trial_converted_at: '2026-12-19' }, 90],
        [{ trial_ends_at: '2026-12-19', trial_converted_at: null }, 30],
    ])('%j is kept %i days', (organization, days) => {
        expect(retentionDaysOf(organization)).toBe(days)
    })

    it('never deletes sooner than 14 days after the owners were told', () => {
        expect(deletionDayOf('2026-12-01T00:00:00.000Z', '2026-12-28T00:00:00.000Z', 30).toISOString()).toBe('2027-01-11T00:00:00.000Z')
    })
})

describe('the metadata of a checkout', () => {
    const subscription = { kind: 'organization_subscription', user_id: 'u1', name: 'Studio', slug: 'studio', workspaces: '12', terms_version: '2026-11-30' }

    it('reads a new organization, and a renewal', () => {
        expect(readOrganizationCheckoutMetadata(subscription)).toEqual({ userId: 'u1', name: 'Studio', slug: 'studio', workspaces: 12, termsVersion: '2026-11-30', locale: null, organizationId: null, starts: false, color: null, iconUrl: null })
        expect(readOrganizationCheckoutMetadata({ ...subscription, organization_id: 'o1' })).toMatchObject({ organizationId: 'o1', starts: false })
        expect(readOrganizationCheckoutMetadata({ ...subscription, organization_id: 'o1', starts: 'true' })).toMatchObject({ organizationId: 'o1', starts: true })
    })

    it('carries the look picked before the payment, and drops a colour that is not one', () => {
        const meta = { userId: 'u1', name: 'Studio', slug: 'studio', workspaces: 12, termsVersion: '2026-11-30', locale: null, organizationId: null, starts: false, color: '#7C3AED', iconUrl: 'https://cdn.test/organization-icons/start/u1/a.png' }
        const written = organizationCheckoutMetadata(meta) as Record<string, string>
        expect(readOrganizationCheckoutMetadata(written)).toEqual({ ...meta, color: '#7c3aed' })
        expect(readOrganizationCheckoutMetadata({ ...written, color: 'purple' })?.color).toBeNull()
        expect(organizationCheckoutMetadata({ ...meta, color: null, iconUrl: null })).not.toHaveProperty('color')
    })

    it.each([{ ...subscription, workspaces: '101' }, { ...subscription, kind: 'lifetime_deal' }, { ...subscription, user_id: '' }])('refuses %j', metadata => {
        expect(readOrganizationCheckoutMetadata(metadata)).toBeNull()
    })
})

describe('seatsOfSubscription', () => {
    const appItem = { price: { id: 'price_whatsapp_slot' }, quantity: 7, metadata: { kind: PRO_APP_ITEM_KIND } }
    const seatItem = { price: { id: 'price_by_hand' }, quantity: 4, metadata: {} }

    // Opened by hand with another price, then given accounts: the first item is no longer the seats.
    it('never counts the accounts an organization gives as its workspaces', () => {
        expect(seatsOfSubscription({ items: { data: [appItem, seatItem] } } as never)).toBe(4)
    })

    // A renewal's add-on lines carry no kind: an older white label price is told by its metadata.
    it('counts the seats on an older white label price, before an add-on without a kind', () => {
        const machineItem = { price: { id: 'price_machine_medium', metadata: {} }, quantity: 2, metadata: {} }
        const olderSeats = { price: { id: 'price_white_label_2026', metadata: { rerun: 'plan', key: 'white_label' } }, quantity: 12, metadata: {} }
        expect(seatsOfSubscription({ items: { data: [machineItem, olderSeats] } } as never)).toBe(12)
    })
})
