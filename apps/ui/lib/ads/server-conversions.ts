import { ATTRIBUTION_COOKIE, LAST_ATTRIBUTION_COOKIE, parseAttribution } from '@rerun/analytics'
import { adClicksKept, reportServerAdConversion } from '@rerun/cloud/meta-conversions'
import { CONSENT_COOKIE, parseConsentCookie, reportBestEffortFailure, type AdMatchUser, type ServerAdConversion } from '@rerun/contracts'

import { cookies, headers } from 'next/headers'
import { after } from 'next/server'

import type { Database } from '@/app/api/database.types'
import { callerIp } from '@/lib/auth/caller-ip'
import { realEmail } from '@/lib/auth/placeholder-email'
import { getSessionIdentity } from '@/supabase/session/getServerSession'
import { APP_URL } from '@/lib/app-url'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// When a conversion is told to the ads from the server, and who it is matched to. Where it goes is
// Rerun Cloud's (`@rerun/cloud/meta-conversions`); a self-hosted install sends nothing.
//
// Everything here is best effort: an ad that misses a conversion never fails a sign-up, a checkout
// or a Stripe webhook, so every report catches its failure and reports it.

export type AdClickContext = Omit<AdMatchUser, 'userId' | 'email'>

type CookieReader = { get(name: string): { value: string } | undefined }

type Conversion = ServerAdConversion['conversion']

// Meta's click cookie, as its pixel writes it: `fb.<subdomain index>.<ms>.<fbclid>`.
const META_CLICK_COOKIE = '_fbc'
const META_BROWSER_COOKIE = '_fbp'

// What the request shows of the ad its visitor may have come from, null for a visitor who refused
// the cookies: then nothing is kept and nothing is reported, as the pixel does in their browser.
export function requestAdContext(headers: Headers, cookies: CookieReader): AdClickContext | null {
    if (refusedCookies(cookies)) return null
    const ip = callerIp(headers)
    return {
        fbp: cookies.get(META_BROWSER_COOKIE)?.value || null,
        fbc: cookies.get(META_CLICK_COOKIE)?.value || clickCookieOfAttribution(cookies),
        clientIp: ip === 'unknown' ? null : ip,
        userAgent: headers.get('user-agent'),
    }
}

// The pixel only writes `_fbc` on a page it loaded on: an ad that landed on a page without it still
// left its `fbclid` in the attribution cookies, the latest campaign first.
const refusedCookies = (cookies: CookieReader) => parseConsentCookie(cookies.get(CONSENT_COOKIE)?.value) === 'denied'

function clickCookieOfAttribution(cookies: CookieReader): string | null {
    const fbclid = parseAttribution(cookies.get(LAST_ATTRIBUTION_COOKIE)?.value).fbclid ?? parseAttribution(cookies.get(ATTRIBUTION_COOKIE)?.value).fbclid
    return fbclid ? `fb.1.${Date.now()}.${fbclid}` : null
}

// A person who refuses the cookies after signing up: the click kept for the webhook goes, so no later
// trial or payment is told about them. The banner reloads the page on a refusal, which lands here.
export function forgetRefusedAdClick(cookies: CookieReader, userId: string): void {
    if (!adClicksKept() || !refusedCookies(cookies)) return
    after(async () => {
        try {
            const { error } = await createServiceRoleClient().from('ad_click_contexts').delete().eq('user_id', userId)
            if (error) reportBestEffortFailure(error, 'ads click not forgotten', { userId })
        } catch (err) {
            reportBestEffortFailure(err, 'ads click not forgotten', { userId })
        }
    })
}

async function send(conversion: Conversion, user: AdMatchUser, sourceUrl: string): Promise<void> {
    try {
        await reportServerAdConversion({ conversion, user, eventTime: new Date(), sourceUrl })
    } catch (err) {
        reportBestEffortFailure(err, 'ads conversion not reported', { event: conversion.event })
    }
}

// An account born on this request: its click is kept for the payments the webhook sees later (only
// where something reads it, never on a self-hosted install), and the registration is told under the id
// its browser uses.
export async function reportSignupConversion(user: { id: string; email: string | null }, context: AdClickContext, conversion: Extract<Conversion, { event: 'CompleteRegistration' }>, sourceUrl: string): Promise<void> {
    if (adClicksKept()) await keepAdClick(user.id, context)
    await send(conversion, { userId: user.id, email: user.email, ...context }, sourceUrl)
}

async function keepAdClick(userId: string, context: AdClickContext): Promise<void> {
    try {
        const { error } = await createServiceRoleClient()
            .from('ad_click_contexts')
            .upsert<Database['public']['Tables']['ad_click_contexts']['Insert']>({ user_id: userId, fbp: context.fbp, fbc: context.fbc, client_ip: context.clientIp, user_agent: context.userAgent }, { onConflict: 'user_id' })
        if (error) reportBestEffortFailure(error, 'ads click not kept', { userId })
    } catch (err) {
        reportBestEffortFailure(err, 'ads click not kept', { userId })
    }
}

// A conversion the signed-in person makes on this request (a checkout just opened), matched on the
// request itself and told after the response.
export async function reportRequestConversion(conversion: Conversion): Promise<void> {
    try {
        const [identity, requestHeaders, requestCookies] = await Promise.all([getSessionIdentity(), headers(), cookies()])
        if (!identity || identity.is_anonymous) return
        const context = requestAdContext(requestHeaders, requestCookies)
        if (!context) return
        const user = { userId: identity.id, email: realEmail(identity.email), ...context }
        after(() => send(conversion, user, requestHeaders.get('referer') ?? APP_URL))
    } catch (err) {
        reportBestEffortFailure(err, 'ads conversion not reported', { event: conversion.event })
    }
}

// A conversion the Stripe webhook sees, with no browser: matched on the click kept when the account
// was born. An account born before that was kept, or whose visitor refused the cookies, has none and
// is told nothing. Answers whether it had one, so a caller skips what only matters to a told account.
export async function reportStoredConversion(user: { id: string; email: string | null }, conversion: Conversion): Promise<boolean> {
    try {
        const { data: context, error } = await selectMaybeSingle(createServiceRoleClient(), 'ad_click_contexts', ['fbp', 'fbc', 'client_ip', 'user_agent'] as const, { user_id: user.id })
        if (error) throw new Error(error.message)
        if (!context) return false
        await send(conversion, { userId: user.id, email: user.email, fbp: context.fbp, fbc: context.fbc, clientIp: context.client_ip, userAgent: context.user_agent }, APP_URL)
        return true
    } catch (err) {
        reportBestEffortFailure(err, 'ads conversion not reported', { event: conversion.event })
        return false
    }
}
