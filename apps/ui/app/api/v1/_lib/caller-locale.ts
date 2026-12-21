import { resolveLocale, type Locale } from '@rerun/i18n'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { localeCookieOf } from '@/lib/i18n/locale-cookie'

// The language the app shows: the account's own choice, else the device's (the web app's cookie, the
// language the mobile app or the browser names).
export function callerLocale(req: Request, ctx: Pick<WorkspaceContext, 'userLocale'>): Locale {
    return resolveLocale({ userLocale: ctx.userLocale, cookie: localeCookieOf(req.headers), acceptLanguage: req.headers.get('accept-language') })
}
