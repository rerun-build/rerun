import { resolveLocale } from '@rerun/i18n'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'

// The language the app shows: the account's own choice, else the phone's.
export function callerLocale(req: Request, ctx: Pick<WorkspaceContext, 'userLocale'>): string {
    return resolveLocale({ userLocale: ctx.userLocale, acceptLanguage: req.headers.get('accept-language') })
}
