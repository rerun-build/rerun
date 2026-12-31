import { analyticsAllowed, detectConsentStatus } from './consent.js'
import type { Currency } from './currency.js'

// A tracking pixel loads `afterInteractive` (or later) while the conversion it has to be told about
// often happens right after a redirect, so the two race. The call is retried on a short interval
// instead of being fired once at a global that is not there yet.
const PIXEL_RETRY_MS = 250
const PIXEL_GIVE_UP_MS = 15_000

export function callPixelWhenLoaded<Pixel>(pixel: () => Pixel | undefined, call: (loaded: Pixel) => void): void {
    if (typeof window === 'undefined') return
    if (!analyticsAllowed(detectConsentStatus())) return

    const giveUpAt = Date.now() + PIXEL_GIVE_UP_MS
    const attempt = () => {
        const loaded = pixel()
        if (loaded) return call(loaded)
        if (Date.now() < giveUpAt) window.setTimeout(attempt, PIXEL_RETRY_MS)
    }
    attempt()
}

// One id per conversion, built the same way in the browser and on the server: Meta keeps one of the
// two copies of an event that share it.
export const adEventId = {
    registration: (userId: string) => `reg_${userId}`,
    checkout: (checkoutSessionId: string) => `chk_${checkoutSessionId}`,
    trial: (subscriptionId: string) => `trial_${subscriptionId}`,
    subscription: (subscriptionId: string) => `sub_${subscriptionId}`,
    invoice: (invoiceId: string) => `inv_${invoiceId}`,
}

type SignupKind = 'self_serve' | 'white_label'

export type AdCurrency = Uppercase<Currency>

export type AdConversion =
    | { event: 'CompleteRegistration'; eventId: string; contentName?: SignupKind }
    | { event: 'InitiateCheckout'; eventId: string; value: number; currency: AdCurrency; contentIds?: string[] }
    | { event: 'StartTrial'; eventId: string; value: number; currency: AdCurrency }

// The fields of Meta's manual advanced matching: the pixel hashes them itself.
export type MetaPixelUserData = { em?: string; external_id?: string }

type MetaPixel = {
    (command: 'track', event: AdConversion['event'], parameters: Record<string, unknown>, options: { eventID: string }): void
    (command: 'init', pixelId: string, userData?: MetaPixelUserData): void
}

declare global {
    interface Window {
        fbq?: MetaPixel
    }
}

// What the server knows of the person behind a conversion, to let Meta match it to an ad click. The
// email and the id go out hashed; the rest is what their browser showed when they signed up, or on
// the request itself.
export type AdMatchUser = {
    userId: string
    email: string | null
    fbp: string | null
    fbc: string | null
    clientIp: string | null
    userAgent: string | null
}

// A conversion the server reports on its own (Rerun Cloud's Conversions API). `Subscribe` and
// `Purchase` only exist here: a payment is seen by the Stripe webhook, never by a browser.
export type ServerAdConversion = {
    conversion: AdConversion | { event: 'Subscribe' | 'Purchase'; eventId: string; value: number; currency: AdCurrency }
    user: AdMatchUser
    eventTime: Date
    sourceUrl: string
}

// Meta's own names for the parameters, the ones the server sends in `custom_data` too.
export function adConversionParameters(conversion: ServerAdConversion['conversion']): Record<string, unknown> {
    switch (conversion.event) {
        case 'CompleteRegistration':
            return conversion.contentName ? { content_name: conversion.contentName } : {}
        case 'InitiateCheckout':
            return { value: conversion.value, currency: conversion.currency, ...(conversion.contentIds ? { content_ids: conversion.contentIds } : {}) }
        case 'StartTrial':
        case 'Subscribe':
        case 'Purchase':
            return { value: conversion.value, currency: conversion.currency }
    }
}

// Rerun Cloud loads the Meta pixel on the app (`@rerun/cloud/support`); a self-hosted install never
// does, so this is a no-op there.
export function reportAdConversion(conversion: AdConversion): void {
    callPixelWhenLoaded(
        () => window.fbq,
        fbq => fbq('track', conversion.event, adConversionParameters(conversion), { eventID: conversion.eventId }),
    )
}
