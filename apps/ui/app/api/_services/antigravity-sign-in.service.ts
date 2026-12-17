import 'server-only'
import { connectionForCreate, takenNames } from '@/app/api/_services/ai-connection.service'
import { ConnectionInputError } from '@/app/api/_services/connection-input-error'
import { findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { suggestName } from '@/lib/engine/ai-sources'
import { openAntigravitySignIn } from '@/lib/engine/sign-in-ticket'
import { EngineRequestError, cancelAntigravitySignIn as engineCancelAntigravitySignIn, engineErrorBody, listConnections as engineListConnections, startAntigravitySignIn as engineStartAntigravitySignIn, submitAntigravitySignInCode as engineSubmitAntigravitySignInCode, supportsAntigravity } from '@/lib/engine/client'
import type { ErrorCode } from '@/lib/i18n/action-error'
import { z } from 'zod'

// A Google AI plan signs in on the machine: the hub starts it and hands the link out, then relays the
// code the person pastes back. The machine creates the connection itself, so no token ever reaches the hub.

const AGY_SIGN_IN_REFUSALS: Partial<Record<string, ErrorCode>> = {
    expired: 'antigravitySignInExpired',
    code_refused: 'antigravityCodeRefused',
    account_already_connected: 'antigravityAccountAlreadyConnected',
    busy: 'antigravitySignInBusy',
    runtime_unavailable: 'antigravityRuntimeUnavailable',
}

const agyRefusalSchema = z.object({ code: z.string() })

function antigravityRefusal(err: unknown): ConnectionInputError | null {
    if (!(err instanceof EngineRequestError)) return null
    const parsed = agyRefusalSchema.safeParse(engineErrorBody(err))
    const code = parsed.success ? AGY_SIGN_IN_REFUSALS[parsed.data.code] : undefined
    return code ? new ConnectionInputError(code) : null
}

export type AntigravitySignInStarted = { signInId: string; verificationUrl: string; expiresAt: number }

// A link asked again lets the one before go, so a machine never holds more sign-ins than people ask.
export async function startAntigravitySignIn(workspaceId: number, previousSignInId?: string): Promise<AntigravitySignInStarted> {
    const conn = await connectionForCreate(workspaceId)
    if (!(await supportsAntigravity(conn))) throw new ConnectionInputError('antigravityNeedsUpdate')
    if (previousSignInId) await engineCancelAntigravitySignIn(conn, previousSignInId).catch(() => {})
    try {
        return await engineStartAntigravitySignIn(conn)
    } catch (err) {
        throw antigravityRefusal(err) ?? err
    }
}

// The machine's sign-in a ticket names, for the code about to be sent to it. A ticket past its life is
// a sign-in the machine has let go of too: the screen offers a new link.
export function openedAntigravitySignIn(ticket: string, userId: string, workspaceId: number): string {
    try {
        return openAntigravitySignIn(ticket, userId, workspaceId).signInId
    } catch (err) {
        if (err instanceof Error && /expired/i.test(err.message)) throw new ConnectionInputError('antigravitySignInExpired')
        throw err
    }
}

export type AntigravityCodeInput = { signInId: string; code: string; connectionId?: string; name?: string }

export async function finishAntigravitySignIn(workspaceId: number, { signInId, code, connectionId, name }: AntigravityCodeInput): Promise<string> {
    const conn = await getWorkspaceConnection(workspaceId)
    if (connectionId) {
        const existing = (await engineListConnections(conn)).connections.find(connection => connection.id === connectionId)
        if (existing?.provider !== 'antigravity') throw new ConnectionInputError('signInOtherProvider')
    }
    try {
        const connection = await engineSubmitAntigravitySignInCode(conn, signInId, { code, ...(connectionId ? { connectionId } : { name: name ?? suggestName('antigravity', await takenNames(workspaceId)) }) })
        return connection.id
    } catch (err) {
        throw antigravityRefusal(err) ?? err
    }
}

export async function cancelAntigravitySignIn(workspaceId: number, signInId: string): Promise<void> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (engine) await engineCancelAntigravitySignIn(engine.conn, signInId)
}
