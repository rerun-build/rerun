import 'server-only'
import { connectionForCreate, takenNames } from '@/app/api/_services/ai-connection.service'
import { ConnectionInputError } from '@/app/api/_services/connection-input-error'
import { findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { suggestName } from '@/lib/engine/ai-sources'
import { openKimiSignIn } from '@/lib/engine/sign-in-ticket'
import { EngineRequestError, cancelKimiSignIn as engineCancelKimiSignIn, engineErrorBody, listConnections as engineListConnections, pollKimiSignIn as enginePollKimiSignIn, startKimiSignIn as engineStartKimiSignIn, supportsKimi, type KimiSignInPollAnswer, type KimiSignInSession } from '@/lib/engine/client'
import type { ErrorCode } from '@/lib/i18n/action-error'
import { z } from 'zod'

// A Kimi Code plan signs in on the machine: the hub starts it and hands out Kimi's link and code, then
// polls the machine until the person has approved it on kimi.ai. The machine stores the connection
// itself, so no token ever reaches the hub.

const KIMI_SIGN_IN_REFUSALS: Partial<Record<string, ErrorCode>> = {
    expired: 'kimiSignInExpired',
    account_already_connected: 'kimiAccountAlreadyConnected',
    not_kimi: 'signInOtherProvider',
    busy: 'kimiSignInBusy',
    runtime_unavailable: 'kimiRuntimeUnavailable',
}

const kimiRefusalSchema = z.object({ code: z.string() })

function kimiRefusal(err: unknown): ConnectionInputError | null {
    if (!(err instanceof EngineRequestError)) return null
    const parsed = kimiRefusalSchema.safeParse(engineErrorBody(err))
    const code = parsed.success ? KIMI_SIGN_IN_REFUSALS[parsed.data.code] : undefined
    return code ? new ConnectionInputError(code) : null
}

// `name` is the one a new connection takes, picked once here rather than on every poll.
export type KimiSignInStarted = KimiSignInSession & { name: string }

// A code asked again lets the one before go, so a machine never holds more sign-ins than people ask.
export async function startKimiSignIn(workspaceId: number, previousSignInId?: string): Promise<KimiSignInStarted> {
    const conn = await connectionForCreate(workspaceId)
    if (!(await supportsKimi(conn))) throw new ConnectionInputError('kimiNeedsUpdate')
    if (previousSignInId) await engineCancelKimiSignIn(conn, previousSignInId).catch(() => {})
    try {
        const session = await engineStartKimiSignIn(conn)
        return { ...session, name: suggestName('kimi', await takenNames(workspaceId)) }
    } catch (err) {
        throw kimiRefusal(err) ?? err
    }
}

// The machine's sign-in a ticket names. A ticket past its life is a sign-in the machine has let go of
// too: the screen offers a new code.
export function openedKimiSignIn(ticket: string, userId: string, workspaceId: number): { signInId: string; name: string } {
    try {
        return openKimiSignIn(ticket, userId, workspaceId)
    } catch (err) {
        if (err instanceof Error && /expired/i.test(err.message)) throw new ConnectionInputError('kimiSignInExpired')
        throw err
    }
}

export type KimiSignInPollInput = { signInId: string; name: string; connectionId?: string }

export async function pollKimiSignIn(workspaceId: number, { signInId, name, connectionId }: KimiSignInPollInput): Promise<KimiSignInPollAnswer> {
    const conn = await getWorkspaceConnection(workspaceId)
    if (connectionId) {
        const existing = (await engineListConnections(conn)).connections.find(connection => connection.id === connectionId)
        if (existing?.provider !== 'kimi') throw new ConnectionInputError('signInOtherProvider')
    }
    try {
        return await enginePollKimiSignIn(conn, signInId, connectionId ? { connectionId } : { name })
    } catch (err) {
        throw kimiRefusal(err) ?? err
    }
}

export async function cancelKimiSignIn(workspaceId: number, signInId: string): Promise<void> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (engine) await engineCancelKimiSignIn(engine.conn, signInId)
}
