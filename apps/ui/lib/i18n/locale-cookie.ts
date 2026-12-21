import { LOCALE_COOKIE } from '@rerun/i18n'

const LOCALE_COOKIE_ENTRY = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`)

// The language this device picked (on the landing, or on another account), read from a request's own
// headers where `cookies()` of next/headers is out of reach.
export function localeCookieOf(headers: Headers): string | null {
    return headers.get('cookie')?.match(LOCALE_COOKIE_ENTRY)?.[1] ?? null
}
