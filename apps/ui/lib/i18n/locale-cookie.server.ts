import 'server-only'

import { requestHost } from '@/lib/request-host'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from '@rerun/i18n'
import { cookies, headers } from 'next/headers'

// On `.rerun.build` the choice is shared with the landing and the other subdomains; an organization's
// own domain keeps it to itself. `null` goes back to following the browser.
export async function writeLocaleCookie(locale: string | null): Promise<void> {
    const cookieStore = await cookies()
    const host = (requestHost(await headers()) ?? '').split(':')[0]
    const domain = host.endsWith('rerun.build') ? '.rerun.build' : undefined
    if (locale === null) cookieStore.set(LOCALE_COOKIE, '', { path: '/', maxAge: 0, domain })
    else cookieStore.set(LOCALE_COOKIE, locale, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax', domain })
}
