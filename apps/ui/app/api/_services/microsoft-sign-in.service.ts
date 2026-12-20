import 'server-only'
import type { MicrosoftSignInStatus } from '@rerun/contracts'
import { connectionForCreate, takenNames } from '@/app/api/_services/ai-connection.service'
import { ConnectionInputError } from '@/app/api/_services/connection-input-error'
import { findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { suggestName } from '@/lib/engine/ai-sources'
import {
    EngineRequestError,
    cancelMicrosoftSignIn as engineCancelMicrosoftSignIn,
    engineErrorBody,
    listConnections as engineListConnections,
    readMicrosoftSignIn as engineReadMicrosoftSignIn,
    startMicrosoftSignIn as engineStartMicrosoftSignIn,
    supportsMicrosoft,
    type MicrosoftSignInSession,
} from '@/lib/engine/client'
import { openMicrosoftSignIn } from '@/lib/engine/sign-in-ticket'
import type { ErrorCode } from '@/lib/i18n/action-error'
import { z } from 'zod'

// A Microsoft 365 Copilot licence signs in on the machine with the device code flow: the hub starts it
// and reads where it stands, the person types a short code on Microsoft's own page in their own browser,
// and the machine creates the connection itself, so no token ever reaches the hub.

const MICROSOFT_SIGN_IN_REFUSALS: Partial<Record<string, ErrorCode>> = {
    expired: 'microsoftSignInExpired',
    code_refused: 'microsoftCodeRefused',
    code_blocked: 'microsoftCodeBlocked',
    declined: 'microsoftSignInDenied',
    account_already_connected: 'microsoftAccountAlreadyConnected',
    busy: 'microsoftSignInBusy',
}

const refusalSchema = z.object({ code: z.string() })

function microsoftRefusal(err: unknown): ConnectionInputError | null {
    if (!(err instanceof EngineRequestError)) return null
    const parsed = refusalSchema.safeParse(engineErrorBody(err))
    const code = parsed.success ? MICROSOFT_SIGN_IN_REFUSALS[parsed.data.code] : undefined
    return code ? new ConnectionInputError(code) : null
}

// A sign-in asked again lets the one before go.
export async function startMicrosoftSignIn(workspaceId: number, { connectionId, previousSignInId }: { connectionId?: string; previousSignInId?: string }): Promise<MicrosoftSignInSession> {
    const conn = await connectionForCreate(workspaceId)
    if (!(await supportsMicrosoft(conn))) throw new ConnectionInputError('microsoftNeedsUpdate')
    if (connectionId) {
        const existing = (await engineListConnections(conn)).connections.find(connection => connection.id === connectionId)
        if (existing?.provider !== 'microsoft') throw new ConnectionInputError('signInOtherProvider')
    }
    if (previousSignInId) await engineCancelMicrosoftSignIn(conn, previousSignInId).catch(() => {})
    try {
        const name = connectionId ? undefined : suggestName('microsoft', await takenNames(workspaceId))
        return await engineStartMicrosoftSignIn(conn, { ...(connectionId ? { connectionId } : {}), ...(name ? { name } : {}) })
    } catch (err) {
        throw microsoftRefusal(err) ?? err
    }
}

// The machine's sign-in a ticket names. A ticket past its life is a sign-in the machine let go of too.
export function openedMicrosoftSignIn(ticket: string, userId: string, workspaceId: number): string {
    try {
        return openMicrosoftSignIn(ticket, userId, workspaceId).signInId
    } catch (err) {
        if (err instanceof Error && /expired/i.test(err.message)) throw new ConnectionInputError('microsoftSignInExpired')
        throw err
    }
}

export async function readMicrosoftSignIn(workspaceId: number, signInId: string): Promise<MicrosoftSignInStatus> {
    try {
        return await engineReadMicrosoftSignIn(await getWorkspaceConnection(workspaceId), signInId)
    } catch (err) {
        throw microsoftRefusal(err) ?? err
    }
}

export async function cancelMicrosoftSignIn(workspaceId: number, signInId: string): Promise<void> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (engine) await engineCancelMicrosoftSignIn(engine.conn, signInId)
}
