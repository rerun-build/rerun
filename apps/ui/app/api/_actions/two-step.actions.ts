'use server'

import type { User } from '@supabase/supabase-js'

import { AuthorizationError } from '@/app/api/_auth/ownership'
import { backupCodesLeft, generateBackupCodes } from '@/lib/auth/two-step/backup-codes'
import { signInWithBackupCode } from '@/lib/auth/two-step/backup-sign-in'
import { describeUserAgent, type SessionDevice } from '@/lib/auth/two-step/devices'
import { methodCount, ownMethods } from '@/lib/auth/two-step/factors'
import { asksSecondStep, hasTwoStep, sessionLevel } from '@/lib/auth/two-step/gate'
import { passkeyAloneOptions, signInWithPasskeyAlone } from '@/lib/auth/two-step/passkey-sign-in'
import { cleanPasskeyName, passkeyRegistrationOptions, passkeySignInOptions, signInWithPasskey, verifyPasskeyRegistration } from '@/lib/auth/two-step/passkeys'
import { getBrand } from '@/lib/brand/server'
import { isWhiteLabel, TWO_STEP_RECOVERY_FACTOR_NAME } from '@rerun/contracts'
import { PASSKEY_MAX, PASSKEY_NAME_MAX, type StoredPasskey, type TwoStepRecord } from '@/lib/auth/two-step/record'
import { enrollRecoveryFactor } from '@/lib/auth/two-step/recovery'
import { opensSecret } from '@/lib/auth/two-step/seal'
import { readTwoStep, writeTwoStep, writeTwoStepFlag } from '@/lib/auth/two-step/store'
import { AppError, failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { createClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getAuthUser, getSigningInAccount } from '@/supabase/session/getServerSession'
import { selectMany } from '@/supabase/supabase-helpers'
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import type { ActionResult } from './space.actions'
import type { Database } from '@/app/api/database.types'
import { WEB_PUSH_PLATFORM } from '@/lib/notifications/web-push-config'

type DeviceTokenUpdate = Database['public']['Tables']['device_tokens']['Update']

export type SecurityMethod = { id: string; createdAt: string; lastUsedAt: string | null }
export type SecurityPasskey = SecurityMethod & { name: string }
export type SecuritySession = { id: string; device: SessionDevice; signedInAt: string | null; lastActiveAt: string | null; activeNow: boolean; current: boolean }
export type SecurityState = { app: SecurityMethod | null; passkeys: SecurityPasskey[]; backupCodesLeft: number | null; sessions: SecuritySession[] }

async function requireAccount(): Promise<User> {
    const account = await getAuthUser()
    if (!account || account.is_anonymous) throw new AuthorizationError('signInToEditAccount')
    return account
}

// Changing a method asks for a session that went through one: Supabase refuses the rest anyway.
async function requireConfirmedSession() {
    const account = await requireAccount()
    const client = await createClient()
    if ((await sessionLevel(client)) !== 'aal2') return { account, client, confirmed: false as const }
    return { account, client, confirmed: true as const }
}

// Removing a factor drops every session it raised back to aal1, and a verified factor goes from an aal2
// session only: removed one after the other with the person's client, the second is refused when the
// first raised the session. The service role removes them in any order and checks no level itself: a
// method of the person's goes once the session's token says aal2, the hub's own recovery factors from any
// session (a first passkey sets two-step up from aal1).
async function deleteFactor(userId: string, factorId: string) {
    const { error } = await createServiceRoleClient().auth.admin.mfa.deleteFactor({ userId, id: factorId })
    if (error) throw new Error(error.message)
}

// `auth.sessions` keeps its times without a zone, in UTC.
function utc(value: string | null): string | null {
    if (!value) return null
    return /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`
}

// A session refreshed this recently is in use.
const ACTIVE_NOW_MS = 5 * 60 * 1000

async function currentSessionId(): Promise<string | null> {
    const { data } = await (await createClient()).auth.getClaims()
    const sessionId = data?.claims.session_id
    return typeof sessionId === 'string' ? sessionId : null
}

async function readSessions(userId: string): Promise<SecuritySession[]> {
    const [{ data: rows }, current] = await Promise.all([
        selectMany(createServiceRoleClient(), 'auth_sessions', ['id', 'created_at', 'updated_at', 'refreshed_at', 'user_agent', 'not_after'] as const, { user_id: userId }, { column: 'updated_at', ascending: false }),
        currentSessionId(),
    ])
    const now = Date.now()
    return (rows ?? [])
        .filter(row => row.id && (!row.not_after || Date.parse(utc(row.not_after)!) > now))
        .map(row => {
            const lastActiveAt = utc(row.refreshed_at ?? row.updated_at ?? row.created_at)
            return {
                id: row.id!,
                device: describeUserAgent(row.user_agent),
                signedInAt: utc(row.created_at),
                lastActiveAt,
                activeNow: row.id === current || (lastActiveAt !== null && now - Date.parse(lastActiveAt) < ACTIVE_NOW_MS),
                current: row.id === current,
            }
        })
        .sort((a, b) => Number(b.current) - Number(a.current))
}

function securityOf(account: User, record: TwoStepRecord, sessions: SecuritySession[]): SecurityState {
    const methods = ownMethods(account, record)
    const { app } = methods
    return {
        app: app ? { id: app.id, createdAt: app.created_at, lastUsedAt: app.last_challenged_at ?? null } : null,
        passkeys: methods.passkeys.map(passkey => ({ id: passkey.id, name: passkey.name, createdAt: passkey.createdAt, lastUsedAt: passkey.lastUsedAt })),
        backupCodesLeft: methodCount(methods) ? backupCodesLeft(record) : null,
        sessions,
    }
}

// `codes` when this load finished a setup that was cut short (its method confirmed, then no flag, no
// recovery factor or no codes): shown once, like at the end of a setup. A recovery factor that no longer
// works (its secret sealed under a key this server lost, or the factor itself gone from the account) is
// made again here, the backup codes kept.
export async function getSecurityAction(): Promise<ActionResult<{ security: SecurityState; codes: string[] | null }>> {
    try {
        const account = await requireAccount()
        const record = await readTwoStep(account.id)
        let current = record
        let codes: string[] | null = null
        const unfinished = !hasTwoStep(account.app_metadata) || !record.recovery || !record.codes?.length
        const recoveryLost = !!record.recovery && !recoveryWorks(account, record.recovery)
        if ((unfinished || recoveryLost) && methodCount(ownMethods(account, record))) {
            const client = await createClient()
            if ((await sessionLevel(client)) === 'aal2') {
                if (unfinished) {
                    codes = await turnOnTwoStep(client, account, record)
                    current = await readTwoStep(account.id)
                } else {
                    // A repair refused (a token still at aal2 on a session the auth server dropped to
                    // aal1) leaves the tab as it is: it is where the person removes a method.
                    try {
                        const repaired = { ...record, recovery: await ensureRecovery(client, account, record) }
                        await writeTwoStep(account.id, repaired)
                        current = repaired
                    } catch (err) {
                        console.warn('[two-step] recovery factor not repaired', err)
                    }
                }
            }
        }
        const sessions = await readSessions(account.id)
        return { ok: true, security: securityOf(account, current, sessions), codes }
    } catch (err) {
        return failureOf(err, 'twoStepLoadFailed')
    }
}

function recoveryWorks(account: User, recovery: NonNullable<TwoStepRecord['recovery']>): boolean {
    return opensSecret(recovery.sealedSecret) && (account.factors ?? []).some(factor => factor.id === recovery.factorId && factor.status === 'verified')
}

// The recovery factor the hub signs in with, kept as long as it works. One that does not is replaced,
// along with any factor left under that name.
async function ensureRecovery(client: Awaited<ReturnType<typeof createClient>>, account: User, record: TwoStepRecord): Promise<NonNullable<TwoStepRecord['recovery']>> {
    const kept = record.recovery
    if (kept && recoveryWorks(account, kept)) return kept
    for (const factor of account.factors ?? []) {
        if (factor.friendly_name === TWO_STEP_RECOVERY_FACTOR_NAME) await deleteFactor(account.id, factor.id)
    }
    return enrollRecoveryFactor(client)
}

// Two-step on: the hub's recovery factor (verifying it leaves the session at aal2, which a first
// passkey alone cannot), the backup codes shown once, the flag, and every other session signed out so
// none of them keeps the account open without it.
async function turnOnTwoStep(client: Awaited<ReturnType<typeof createClient>>, account: User, record: TwoStepRecord): Promise<string[]> {
    const recovery = await ensureRecovery(client, account, record)
    const { codes, salt, stored } = generateBackupCodes()
    await writeTwoStep(account.id, { ...record, recovery, salt, codes: stored })
    await writeTwoStepFlag(account.id, true)
    await client.auth.signOut({ scope: 'others' })
    await client.auth.refreshSession()
    return codes
}

// Called once the authenticator app is set up and verified in the browser, which left the session at
// aal2. The first method turns two-step on. When that fails, the method goes again, so the account is
// left as the error says, without a method the sign-in would not ask for.
export async function finishTwoStepSetupAction(params: { factorId: string }): Promise<ActionResult<{ codes: string[] | null }>> {
    let firstMethod: { client: Awaited<ReturnType<typeof createClient>>; userId: string } | null = null
    try {
        const { account, client, confirmed } = await requireConfirmedSession()
        if (!confirmed) return failure('twoStepConfirmFirst')
        const { data: fresh } = await client.auth.getUser()
        const current = fresh.user ?? account
        if (!(current.factors ?? []).some(factor => factor.id === params.factorId && factor.status === 'verified')) return failure('twoStepNotYours')

        const record = await readTwoStep(account.id)
        if (hasTwoStep(current.app_metadata) && record.recovery && record.codes?.length) return { ok: true, codes: null }

        firstMethod = hasTwoStep(current.app_metadata) ? null : { client, userId: account.id }
        return { ok: true, codes: await turnOnTwoStep(client, current, record) }
    } catch (err) {
        console.error('[two-step] turning on with the authenticator app failed', err)
        if (firstMethod && !(await rollBackFirstMethod(firstMethod.client, firstMethod.userId, { factorId: params.factorId }))) return failure('twoStepSetupUncertain')
        return failureOf(err, 'twoStepSetupFailed')
    }
}

async function deleteRecoveryFactors(client: Awaited<ReturnType<typeof createClient>>, userId: string) {
    const { data, error } = await client.auth.mfa.listFactors()
    if (error) console.error('[two-step] rollback: recovery factors not listed', userId, error.message)
    for (const factor of data?.all ?? []) {
        if (factor.friendly_name === TWO_STEP_RECOVERY_FACTOR_NAME) await deleteFactor(userId, factor.id).catch(logRollbackFailure('recovery factor left', userId))
    }
}

function logRollbackFailure(what: string, userId: string) {
    return (err: unknown) => console.error(`[two-step] rollback: ${what}`, userId, err)
}

// What a first method left behind when turning two-step on failed half way. The flag goes first: an
// account that asks for a second step it never got its codes for is locked out, while a factor or a
// passkey left over only shows in its settings. False when the flag may still be on.
async function rollBackFirstMethod(client: Awaited<ReturnType<typeof createClient>>, userId: string, method: { factorId: string } | { passkeyId: string }): Promise<boolean> {
    const flagOff = await writeTwoStepFlag(userId, false).then(
        () => true,
        err => {
            logRollbackFailure('flag left on', userId)(err)
            return false
        },
    )
    await deleteRecoveryFactors(client, userId)
    if ('factorId' in method) {
        await deleteFactor(userId, method.factorId).catch(logRollbackFailure('authenticator app left', userId))
    } else {
        const { passkeyId } = method
        await readTwoStep(userId)
            .then(record => writeTwoStep(userId, { ...record, passkeys: (record.passkeys ?? []).filter(passkey => passkey.id !== passkeyId) }))
            .catch(logRollbackFailure('passkey left', userId))
    }
    return flagOff
}

// A passkey is set up on the hub's own address only. On an account with two-step already on, from a
// session that went through it; on one without, it is the first method and turns two-step on.
type PasskeySetup = { refusal: ActionFailure } | { refusal: null; account: User; client: Awaited<ReturnType<typeof createClient>>; record: TwoStepRecord }

async function requirePasskeySetup(): Promise<PasskeySetup> {
    const account = await requireAccount()
    if (isWhiteLabel(await getBrand())) return { refusal: failure('twoStepSetupFailed') }
    const client = await createClient()
    if (asksSecondStep(account) && (await sessionLevel(client)) !== 'aal2') return { refusal: failure('twoStepConfirmFirst') }
    const record = await readTwoStep(account.id)
    if ((record.passkeys?.length ?? 0) >= PASSKEY_MAX) return { refusal: failure('passkeyLimit', { max: PASSKEY_MAX }) }
    return { refusal: null, account, client, record }
}

export async function startPasskeySetupAction(): Promise<ActionResult<{ options: PublicKeyCredentialCreationOptionsJSON }>> {
    try {
        const setup = await requirePasskeySetup()
        if (setup.refusal) return setup.refusal
        return { ok: true, options: await passkeyRegistrationOptions(setup.account, setup.record) }
    } catch (err) {
        return failureOf(err, 'twoStepSetupFailed')
    }
}

// The browser's answer to the setup above. The first method also turns two-step on, and when that
// fails the passkey goes again, so the account is left as the error says.
export async function finishPasskeySetupAction(params: { response: RegistrationResponseJSON; name: string }): Promise<ActionResult<{ passkeyId: string; codes: string[] | null }>> {
    let firstMethod: { client: Awaited<ReturnType<typeof createClient>>; userId: string; passkeyId: string } | null = null
    try {
        const setup = await requirePasskeySetup()
        if (setup.refusal) return setup.refusal
        const { account, client } = setup
        const verified = await verifyPasskeyRegistration(account.id, params.response, cleanPasskeyName(params.name) ?? 'Passkey')
        if (!verified) return failure('twoStepSetupFailed')
        const record: TwoStepRecord = { ...verified.record, passkeys: [...(verified.record.passkeys ?? []), verified.passkey] }
        if (hasTwoStep(account.app_metadata) && record.recovery && record.codes?.length) {
            await writeTwoStep(account.id, record)
            return { ok: true, passkeyId: verified.passkey.id, codes: null }
        }

        firstMethod = hasTwoStep(account.app_metadata) ? null : { client, userId: account.id, passkeyId: verified.passkey.id }
        return { ok: true, passkeyId: verified.passkey.id, codes: await turnOnTwoStep(client, account, record) }
    } catch (err) {
        console.error('[two-step] turning on with a passkey failed', err)
        if (firstMethod && !(await rollBackFirstMethod(firstMethod.client, firstMethod.userId, { passkeyId: firstMethod.passkeyId }))) return failure('twoStepSetupUncertain')
        return failureOf(err, 'twoStepSetupFailed')
    }
}

export async function renamePasskeyAction(params: { passkeyId: string; name: string }): Promise<ActionResult> {
    try {
        const account = await requireAccount()
        const clean = (params.name ?? '').trim().replace(/\s+/g, ' ')
        if (!clean) return failure('passkeyNameRequired')
        if (clean.length > PASSKEY_NAME_MAX) return failure('passkeyNameTooLong', { max: PASSKEY_NAME_MAX })
        const record = await readTwoStep(account.id)
        if (!(record.passkeys ?? []).some(passkey => passkey.id === params.passkeyId)) return failure('twoStepNotYours')
        const rename = (passkey: StoredPasskey) => (passkey.id === params.passkeyId ? { ...passkey, name: clean } : passkey)
        await writeTwoStep(account.id, { ...record, passkeys: record.passkeys!.map(rename) })
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'passkeySaveFailed')
    }
}

// The last method gone, two-step goes with it: the recovery factor, the codes, the flag. `methodId` is
// the authenticator app's factor or one of the hub's passkeys.
export async function removeTwoStepMethodAction(params: { methodId: string }): Promise<ActionResult> {
    try {
        const { account, client, confirmed } = await requireConfirmedSession()
        if (!confirmed) return failure('twoStepConfirmFirst')
        const record = await readTwoStep(account.id)
        const methods = ownMethods(account, record)
        const isApp = methods.app?.id === params.methodId
        if (!isApp && !methods.passkeys.some(passkey => passkey.id === params.methodId)) return failure('twoStepNotYours')

        const last = methodCount(methods) === 1
        if (last) {
            for (const factor of account.factors ?? []) {
                if (factor.friendly_name === TWO_STEP_RECOVERY_FACTOR_NAME || factor.id === record.recovery?.factorId) await deleteFactor(account.id, factor.id)
            }
        }
        if (isApp) await deleteFactor(account.id, params.methodId)

        if (!last) {
            if (!isApp) await writeTwoStep(account.id, { ...record, passkeys: methods.passkeys.filter(passkey => passkey.id !== params.methodId) })
            return { ok: true }
        }
        await writeTwoStep(account.id, null)
        await writeTwoStepFlag(account.id, false)
        await client.auth.refreshSession()
        return { ok: true }
    } catch (err) {
        if (err instanceof AppError) return failureOf(err)
        console.warn('[two-step] method not removed', err)
        return failure('twoStepRemoveFailed')
    }
}

export async function newBackupCodesAction(): Promise<ActionResult<{ codes: string[] }>> {
    try {
        const { account, client, confirmed } = await requireConfirmedSession()
        if (!confirmed) return failure('twoStepConfirmFirst')
        const record = await readTwoStep(account.id)
        if (!methodCount(ownMethods(account, record))) return failure('twoStepConfirmFirst')
        const recovery = await ensureRecovery(client, account, record)
        const { codes, salt, stored } = generateBackupCodes()
        await writeTwoStep(account.id, { ...record, recovery, salt, codes: stored })
        return { ok: true, codes }
    } catch (err) {
        return failureOf(err, 'twoStepCodesFailed')
    }
}

// At sign-in, the second step with a backup code: spent, then the session is raised by the hub.
export async function spendBackupCodeAction(params: { code: string }): Promise<ActionResult> {
    try {
        const signingIn = await getSigningInAccount()
        if (!signingIn || signingIn.user.is_anonymous) throw new AuthorizationError('signInToEditAccount')
        const result = await signInWithBackupCode(await createClient(), signingIn.user.id, params.code)
        if (!result.ok) return failure(result.reason === 'too_many' ? 'backupCodeTooManyTries' : 'backupCodeWrong')
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'backupCodeWrong')
    }
}

async function requireSigningIn() {
    const signingIn = await getSigningInAccount()
    if (!signingIn || signingIn.user.is_anonymous) throw new AuthorizationError('signInToEditAccount')
    return signingIn.user
}

// At sign-in, the second step with a passkey: every passkey of the account is offered.
export async function startPasskeySignInAction(): Promise<ActionResult<{ options: PublicKeyCredentialRequestOptionsJSON }>> {
    try {
        const user = await requireSigningIn()
        if (isWhiteLabel(await getBrand())) return failure('passkeyRefused')
        const options = await passkeySignInOptions(user.id)
        if (!options) return failure('passkeyRefused')
        return { ok: true, options }
    } catch (err) {
        return failureOf(err, 'passkeyRefused')
    }
}

export async function finishPasskeySignInAction(params: { response: AuthenticationResponseJSON }): Promise<ActionResult> {
    try {
        const user = await requireSigningIn()
        const result = await signInWithPasskey(await createClient(), user.id, params.response)
        if (!result.ok) return failure(result.reason === 'too_many' ? 'backupCodeTooManyTries' : 'passkeyRefused')
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'passkeyRefused')
    }
}

// From the sign-in page, a passkey alone: no account yet, the passkey chosen names it. Passkeys belong
// to the hub's own address, never to an organization's.
export async function startPasskeyAloneSignInAction(): Promise<ActionResult<{ options: PublicKeyCredentialRequestOptionsJSON }>> {
    try {
        if (isWhiteLabel(await getBrand())) return failure('passkeyRefused')
        return { ok: true, options: await passkeyAloneOptions() }
    } catch (err) {
        return failureOf(err, 'passkeyRefused')
    }
}

// The session opens straight at aal2, its cookies set by the request's own client.
export async function finishPasskeyAloneSignInAction(params: { response: AuthenticationResponseJSON }): Promise<ActionResult> {
    try {
        if (isWhiteLabel(await getBrand())) return failure('passkeySignInRefused')
        const result = await signInWithPasskeyAlone(await createClient(), params.response)
        if (!result.ok) return failure(result.reason === 'too_many' ? 'backupCodeTooManyTries' : 'passkeySignInRefused')
        return { ok: true }
    } catch (err) {
        console.warn('[two-step] passkey sign-in failed', err)
        return failure('passkeyRefused')
    }
}

export async function signOutSessionAction(params: { sessionId: string }): Promise<ActionResult> {
    try {
        const account = await requireAccount()
        if (params.sessionId === (await currentSessionId())) return failure('signOutSessionFailed')
        const { error } = await createServiceRoleClient().from('auth_sessions').delete().eq('id', params.sessionId).eq('user_id', account.id)
        if (error) throw new Error(error.message)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'signOutSessionFailed')
    }
}

// The browsers of those sessions stop ringing too. This one's subscription goes with them, and comes
// back at once: the page subscribes it again (`syncWebPush`).
export async function signOutOtherSessionsAction(): Promise<ActionResult> {
    try {
        const account = await requireAccount()
        const { error } = await (await createClient()).auth.signOut({ scope: 'others' })
        if (error) throw new Error(error.message)
        const { error: revokeError } = await createServiceRoleClient().from('device_tokens').update<DeviceTokenUpdate>({ revoked_at: new Date().toISOString() }).eq('user_id', account.id).eq('platform', WEB_PUSH_PLATFORM).is('revoked_at', null)
        if (revokeError) console.error('[two-step] failed to revoke the browsers of the other sessions', revokeError)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'signOutSessionFailed')
    }
}
