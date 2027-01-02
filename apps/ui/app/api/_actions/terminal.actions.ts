'use server'

import { terminalTargetSchema, type TerminalTarget } from '@rerun/contracts'

import { deniedCode, type DeniedCode } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { terminalSocketUrl } from '@/app/api/_services/terminal.service'
import { AppError, failure, failureOf, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'

// `denied` lets the v1 route answer the 403 or 404 a thrown refusal would have.
export type TerminalSocket = { ok: true; socketUrl: string } | (ActionFailure & { denied?: DeniedCode })

// Refusals the other routes answer with a 422: here, asking again gives the same answer.
const LASTING_REFUSALS: Partial<Record<ErrorCode, DeniedCode>> = { computersAdminOnly: 'forbidden', terminalNotAllowed: 'forbidden', computerNotFound: 'not_found' }

// Also what a reconnect calls: the ticket in the URL opens one terminal, within the minute.
export async function openTerminalAction(target: TerminalTarget): Promise<TerminalSocket> {
    try {
        const ctx = await requireWorkspaceContext()
        return { ok: true, socketUrl: await terminalSocketUrl(ctx.workspace.id, { id: ctx.userId, anonymous: ctx.authUser.is_anonymous ?? false }, terminalTargetSchema.parse(target)) }
    } catch (err) {
        if (err instanceof AppError) return { ...failureOf(err), denied: deniedCode(err) ?? LASTING_REFUSALS[err.code] }
        console.error('[terminal]', err)
        return failure('terminalUnreachable')
    }
}
