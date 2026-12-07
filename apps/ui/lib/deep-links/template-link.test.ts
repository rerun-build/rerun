import { describe, expect, it } from 'vitest'

import { purchaseReturnStepOf, shareLinkStepOf, templateLinkStepOf } from './template-link'

const ONBOARDED = { onboarded_at: '2026-01-02T00:00:00Z', is_sandbox: false }
const ARRIVING = { onboarded_at: null, is_sandbox: false }
const SANDBOX = { onboarded_at: null, is_sandbox: true }

describe('purchaseReturnStepOf', () => {
    const step = (outcome: string, slug: string | null, sessionId: string | null, pendingTemplateLink: string | null = null) => purchaseReturnStepOf({ outcome, slug, sessionId, pendingTemplateLink })

    it('shows the purchase of a paid template, with its session when there is one', () => {
        expect(step('success', 'crm', 'cs_1')).toEqual({ kind: 'show_purchase', slug: 'crm', sessionId: 'cs_1' })
        expect(step('success', 'crm', null)).toEqual({ kind: 'show_purchase', slug: 'crm', sessionId: null })
    })

    it('reopens the template page after a cancel', () => {
        expect(step('cancel', 'crm', null)).toEqual({ kind: 'cancelled', reopenSlug: 'crm' })
        expect(step('cancel', null, null, 'other')).toEqual({ kind: 'cancelled', reopenSlug: null })
    })

    it('does nothing without a template to show', () => {
        expect(step('success', null, 'cs_1', 'other')).toEqual({ kind: 'none' })
    })

    it('only confirms the session of a template bought from the arrival funnel', () => {
        expect(step('success', 'crm', 'cs_1', 'crm')).toEqual({ kind: 'confirm', sessionId: 'cs_1' })
        expect(step('success', 'crm', null, 'crm')).toEqual({ kind: 'none' })
        expect(step('cancel', 'crm', 'cs_1', 'crm')).toEqual({ kind: 'cancelled', reopenSlug: null })
    })

    it('treats a return with no slug and nothing parked as the funnel’s', () => {
        expect(step('success', null, 'cs_1', null)).toEqual({ kind: 'confirm', sessionId: 'cs_1' })
    })
})

describe('templateLinkStepOf', () => {
    it('opens on an onboarded workspace once the Chief of Staff is a companion', () => {
        expect(templateLinkStepOf(ONBOARDED, { waitlisted: false, funnel: 'companion' })).toBe('open')
        expect(templateLinkStepOf(SANDBOX, { waitlisted: false, funnel: 'companion' })).toBe('open')
    })

    it('waits while the Chief of Staff has not answered', () => {
        expect(templateLinkStepOf(ONBOARDED, { waitlisted: false, funnel: 'unknown' })).toBe('wait')
    })

    it('parks the slug behind the waitlist or during the arrival funnel', () => {
        expect(templateLinkStepOf(ONBOARDED, { waitlisted: true, funnel: 'companion' })).toBe('park')
        expect(templateLinkStepOf(ARRIVING, { waitlisted: false, funnel: 'unknown' })).toBe('park')
    })
})

describe('shareLinkStepOf', () => {
    it('opens on an onboarded workspace or a sandbox', () => {
        expect(shareLinkStepOf(ONBOARDED, false)).toBe('open')
        expect(shareLinkStepOf(SANDBOX, false)).toBe('open')
    })

    it('parks the token during the arrival funnel', () => {
        expect(shareLinkStepOf(ARRIVING, false)).toBe('park')
    })

    it('parks it and closes the page behind the waitlist', () => {
        expect(shareLinkStepOf(ONBOARDED, true)).toBe('park_and_close')
        expect(shareLinkStepOf(ARRIVING, true)).toBe('park_and_close')
    })
})
