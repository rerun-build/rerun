import 'server-only'

import { errorMessage } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { openSessionFor, type OpenedSession } from '@/lib/auth/open-session'
import { claimAttempt } from '@/lib/rate-limit/attempts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { generateAuthenticationOptions, verifyAuthenticationResponse, type AuthenticationResponseJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createHash } from 'crypto'
import { claimSecondStepTry } from './backup-sign-in'
import { hasTwoStep } from './gate'
import { refusedPasskey, relyingParty } from './passkeys'
import { elevateSession } from './recovery'
import { passkeyChallengeSealer } from './seal'
import { readTwoStep, writeTwoStep } from './store'

const CHALLENGE_TTL_MS = 5 * 60 * 1000
// Longer than the challenge lives, so the record that it was spent outlasts it.
const SPENT_WINDOW_SECONDS = CHALLENGE_TTL_MS / 1000 + 60

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The challenge carries its own expiry, sealed by the hub: nothing is written when it is asked for, so
// the browser can ask for one on every visit of the sign-in page.
function sealedChallenge(now = Date.now()): string {
    return passkeyChallengeSealer.seal(JSON.stringify({ exp: now + CHALLENGE_TTL_MS }))
}

// The challenge the authenticator signed, base64url of the sealed text: one of the hub's, still good.
function challengeHolds(challenge: string, now = Date.now()): boolean {
    try {
        const { exp } = JSON.parse(passkeyChallengeSealer.open(Buffer.from(challenge, 'base64url').toString('utf8'))) as { exp?: unknown }
        return typeof exp === 'number' && exp > now
    } catch {
        return false
    }
}

// Every passkey this device holds for the hub is offered: the account is found from the one chosen.
// The person proves who they are on the device (Face ID, Touch ID, a PIN), so the passkey is both steps.
export async function passkeyAloneOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const { rpID } = await relyingParty()
    return generateAuthenticationOptions({ rpID, userVerification: 'required', challenge: sealedChallenge() })
}

// A passkey is created with the account's id as its user handle (see passkeyRegistrationOptions), and
// every passkey created so far carries it. A handle that names another account finds no passkey of
// that id there, or one whose key the signature does not match.
function accountOfHandle(userHandle: string | undefined): string | null {
    if (!userHandle) return null
    const userId = Buffer.from(userHandle, 'base64url').toString('utf8')
    return UUID_PATTERN.test(userId) ? userId : null
}

export type PasskeyAloneSignIn = { ok: true; session: OpenedSession } | { ok: false; reason: 'refused' | 'too_many' }

const refused: PasskeyAloneSignIn = { ok: false, reason: 'refused' }

// The whole sign-in by a passkey: counted with the account's second steps, the signature, the person's
// own check on the device and the challenge's freshness verified, the challenge spent once, then a
// session opened by `session` and raised to aal2 by the hub's recovery factor. A try is counted only
// for a passkey the account holds: a handle anyone can write must not use up the account's tries.
export async function signInWithPasskeyAlone(session: SupabaseClient<Database>, response: AuthenticationResponseJSON): Promise<PasskeyAloneSignIn> {
    const userId = accountOfHandle(response.response.userHandle)
    if (!userId) return refused

    const record = await readTwoStep(userId)
    const passkey = record.passkeys?.find(candidate => candidate.credentialId === response.id)
    if (!passkey || !record.recovery) return refused
    if (!(await claimSecondStepTry(userId))) return { ok: false, reason: 'too_many' }
    const { data: account } = await createServiceRoleClient().auth.admin.getUserById(userId)
    if (!account.user || !hasTwoStep(account.user.app_metadata)) return refusedPasskey(userId, 'two-step off')

    const signed = { challenge: '' }
    const { rpID, origins } = await relyingParty()
    const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge => {
            signed.challenge = challenge
            return challengeHolds(challenge)
        },
        expectedOrigin: origins,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: { id: passkey.credentialId, publicKey: Buffer.from(passkey.publicKey, 'base64url'), counter: passkey.counter, transports: passkey.transports },
    }).catch((error: unknown) => {
        refusedPasskey(userId, errorMessage(error))
        return null
    })
    if (!verification) return refused
    if (!verification.verified || !signed.challenge) return refusedPasskey(userId, 'not verified')
    const spentOnce = await claimAttempt([`passkey-challenge:${createHash('sha256').update(signed.challenge).digest('base64url')}`], 1, SPENT_WINDOW_SECONDS)
    if (!spentOnce) return refusedPasskey(userId, 'challenge already spent')

    const used = { ...passkey, counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date().toISOString() }
    await writeTwoStep(userId, { ...record, passkeys: record.passkeys!.map(candidate => (candidate.id === passkey.id ? used : candidate)) })

    if (!(await openSessionFor(session, userId, 'passkey-sign-in'))) throw new Error('Could not open the session')
    try {
        return { ok: true, session: await elevateSession(session, record.recovery) }
    } catch (err) {
        await session.auth.signOut({ scope: 'local' }).catch(() => {})
        throw err
    }
}
