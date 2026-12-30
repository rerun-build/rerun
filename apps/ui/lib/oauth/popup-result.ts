import { randomBytes } from 'node:crypto'
import { ApiError } from '@/lib/api-error'
import { refusal, refusalOf, type ActionRefusal } from '@/lib/i18n/action-error'
import { SIGN_IN_OUTCOME_KEY, signInSettledPath, type SettledSignIn } from '@/lib/oauth/sign-in-window'
import { THEME_COOKIE } from '@rerun/ui/theme'
import { getTranslations } from 'next-intl/server'
import { NextResponse } from 'next/server'

// JSON.stringify leaves `<`, `>` and `&` alone, so a value holding `</script>` would close the
// script block it is printed into. U+2028/2029 are line terminators for JavaScript but not for JSON.
export const scriptSafeJson = (value: unknown): string =>
    JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

export type OAuthPopupResult = { channel: string; message: Record<string, unknown>; outcome: SettledSignIn }

// The page an OAuth popup lands on after the provider redirects back: it tells the app how it went,
// then hands over to the sign-in window, which shows it. The provider's error text and the connected
// account end up in its script, so every value is escaped for it, and the page carries a CSP that only
// runs the script it was born with. They reach the window through its storage, never through its address,
// so no link can make it say something.
export function oauthPopupResponse({ channel, message, outcome }: OAuthPopupResult): NextResponse {
    const nonce = randomBytes(16).toString('base64')
    // Providers that set Cross-Origin-Opener-Policy: same-origin on their authorize page
    // (e.g. Waalaxy) sever window.opener, so postMessage never reaches the app. BroadcastChannel
    // is same-origin and unaffected, so it delivers the result regardless of the opener link.
    const html = `<!doctype html><meta charset="utf-8">
<style nonce="${nonce}">:root{color-scheme:light dark}</style>
<body>
<script nonce="${nonce}">
  var theme = document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/)
  if (theme) document.documentElement.style.colorScheme = theme[1]
  var msg = ${scriptSafeJson(message)}
  try { new BroadcastChannel(${scriptSafeJson(channel)}).postMessage(msg) } catch (e) {}
  try { if (window.opener) window.opener.postMessage(msg, window.location.origin) } catch (e) {}
  try { window.sessionStorage.setItem(${scriptSafeJson(SIGN_IN_OUTCOME_KEY)}, ${scriptSafeJson(JSON.stringify(outcome))}) } catch (e) {}
  window.location.replace(${scriptSafeJson(signInSettledPath(outcome.state))})
</script>
</body>`
    return new NextResponse(html, {
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store',
        },
    })
}

// What stopped a sign-in, with the code its window translates, also when a service shared with the
// JSON routes threw it with a status.
export function signInRefusalOf(err: unknown): ActionRefusal {
    return err instanceof ApiError && err.code ? refusal(err.code, err.params) : refusalOf(err, 'authorizationFailed')
}

// How a failed sign-in reads in its window, in the reader's language.
export async function failedSignIn(refusal: ActionRefusal): Promise<SettledSignIn> {
    if (!refusal.code) return { state: 'failed', reason: refusal.error }
    const t = await getTranslations('errors')
    return { state: 'failed', reason: t(refusal.code, refusal.params as never) }
}
