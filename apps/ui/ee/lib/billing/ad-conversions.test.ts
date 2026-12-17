import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adEventId, reportAdConversion } from '@rerun/contracts'

// The Meta pixel of Rerun Cloud loads after the page while a sign-up or a payment can land first.
describe('reportAdConversion', () => {
    function stubBrowser(consentCookie: string) {
        vi.stubGlobal('document', { cookie: consentCookie })
        vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) })
        return vi.fn()
    }

    beforeEach(() => vi.useFakeTimers())
    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })

    it('sends a trial with its value and the id the server sends it under', () => {
        const fbq = stubBrowser('rerun-consent=v1:granted:1')
        window.fbq = fbq
        reportAdConversion({ event: 'StartTrial', eventId: adEventId.trial('sub_1'), value: 29, currency: 'USD' })
        expect(fbq).toHaveBeenCalledWith('track', 'StartTrial', { value: 29, currency: 'USD' }, { eventID: 'trial_sub_1' })
    })

    it('sends an opened checkout with its price', () => {
        const fbq = stubBrowser('rerun-consent=v1:granted:1')
        window.fbq = fbq
        reportAdConversion({ event: 'InitiateCheckout', eventId: adEventId.checkout('cs_1'), value: 29, currency: 'USD', contentIds: ['price_1'] })
        expect(fbq).toHaveBeenCalledWith('track', 'InitiateCheckout', { value: 29, currency: 'USD', content_ids: ['price_1'] }, { eventID: 'chk_cs_1' })
    })

    it('waits for a pixel that has not loaded yet', () => {
        const fbq = stubBrowser('rerun-consent=v1:granted:1')
        reportAdConversion({ event: 'CompleteRegistration', eventId: adEventId.registration('user-1') })
        expect(fbq).not.toHaveBeenCalled()

        window.fbq = fbq
        vi.advanceTimersByTime(1000)
        expect(fbq).toHaveBeenCalledWith('track', 'CompleteRegistration', {}, { eventID: 'reg_user-1' })
    })

    it('does nothing where no pixel ever loads, as on a self-hosted install', () => {
        const fbq = stubBrowser('rerun-consent=v1:granted:1')
        reportAdConversion({ event: 'StartTrial', eventId: 'trial_sub_1', value: 29, currency: 'USD' })
        vi.advanceTimersByTime(60_000)

        window.fbq = fbq
        vi.advanceTimersByTime(60_000)
        expect(fbq).not.toHaveBeenCalled()
    })

    it('reports nothing for a visitor who refused cookies', () => {
        const fbq = stubBrowser('rerun-consent=v1:denied:1')
        window.fbq = fbq
        reportAdConversion({ event: 'StartTrial', eventId: 'trial_sub_1', value: 29, currency: 'USD' })
        expect(fbq).not.toHaveBeenCalled()
    })
})
