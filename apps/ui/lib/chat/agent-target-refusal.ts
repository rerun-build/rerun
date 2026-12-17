import { getTranslations } from 'next-intl/server'
import { MissingPermissionError } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { AppError } from '@/lib/i18n/action-error'

export const COWORKER_UNAVAILABLE = 'Coworker not configured or not found'

// Why a coworker cannot be talked to, in the language of the person asking: switched off, inactive for
// want of a slot, its template ended, no machine yet. One out of the caller's reach reads as missing, as
// it always did. `error` stays the sentence a build shows as it is; `code` names the refusal.
export async function agentTargetRefusal(err: unknown): Promise<Response> {
    // Reached, but the role does not allow it: said as such, never as a coworker that is not there.
    if ((err instanceof AppError && !(err instanceof AuthorizationError)) || err instanceof MissingPermissionError) {
        const t = await getTranslations('errors')
        return Response.json({ error: t(err.code, err.params as never), code: err.code }, { status: 400 })
    }
    if (!(err instanceof AuthorizationError)) console.error('[chat] could not reach the coworker', err)
    return Response.json({ error: COWORKER_UNAVAILABLE }, { status: 400 })
}
