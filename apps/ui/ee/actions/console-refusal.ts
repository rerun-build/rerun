import { z } from 'zod'

import { AppError, failure, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'

// What a person in an agency reads is one of ours: a database or a machine error stays in the logs.
export function refused(err: unknown, fallback: ErrorCode = 'generic'): ActionFailure {
    if (err instanceof AppError) return failure(err.code, err.params)
    if (err instanceof z.ZodError) return failure('invalidRequest')
    console.error('[organizations] action failed', err)
    return failure(fallback)
}
