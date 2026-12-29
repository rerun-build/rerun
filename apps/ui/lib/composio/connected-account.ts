import { sleep, VAULT_ACCOUNT_LABEL_MAX } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'
import { formerLabelIsStale } from '@/lib/vault/account-name'
import { accountIdentityRequest } from './account-identity'
import { ComposioApiError, type ComposioConnectedAccount, type ComposioProject, deleteConnectedAccount, getAuthConfigScopes, getConnectedAccount, googleAccountEmail, proxyAccountGet } from './client'
import type { ComposioReturn } from './oauth'
import { findConnectedAccount, forgetPinnedAccount } from './project'

const ACTIVE_POLL_ATTEMPTS = 5
const ACTIVE_POLL_DELAY_MS = 1000

// Only Google's scopes are compared: Microsoft and LinkedIn write what they grant in another form
// than what the auth config asks for, so every one of their accounts would look partial. Gmail's full
// access is the one Google scope outside googleapis.com.
const GOOGLE_SCOPE_PREFIX = 'https://www.googleapis.com/auth/'
const GOOGLE_SCOPE_PREFIXES = [GOOGLE_SCOPE_PREFIX, 'https://mail.google.com/']

// Google always reports the long form. The bare `email` is also what LinkedIn and Microsoft grant, and
// their tokens must never be sent to Google.
const GOOGLE_EMAIL_SCOPE = `${GOOGLE_SCOPE_PREFIX}userinfo.email`

// Asked only to name the account. No tool needs them, so an account connected before an auth config
// started asking for them is still complete.
const GOOGLE_IDENTITY_SCOPES = new Set([GOOGLE_EMAIL_SCOPE, 'email', 'openid', 'profile', `${GOOGLE_SCOPE_PREFIX}userinfo.profile`])

// Permissions a person may leave unticked without the app ceasing to work: Gmail's auth config asks for
// the People API, which only GMAIL_SEARCH_PEOPLE uses, and a mailbox works without it (RER-1395). Kept
// by toolkit, so an app built on contacts still requires them.
const PEOPLE_API_SCOPES = ['contacts', 'contacts.readonly', 'contacts.other.readonly', 'profile.emails.read', 'profile.language.read', 'user.addresses.read', 'user.birthday.read', 'user.emails.read', 'user.phonenumbers.read'].map(scope => `${GOOGLE_SCOPE_PREFIX}${scope}`)
const OPTIONAL_GOOGLE_SCOPES: Record<string, ReadonlySet<string>> = { gmail: new Set(PEOPLE_API_SCOPES) }

// The permissions the app needs that the person left unticked, or undefined when it cannot be told: an
// account whose grant Composio does not report, or an auth config it cannot read.
export async function missingRequestedScopes(project: ComposioProject, account: Pick<ComposioConnectedAccount, 'id' | 'grantedScopes' | 'toolkit'>, authConfigId: string): Promise<string[] | undefined> {
    if (!account.grantedScopes) return undefined
    let requested: string[]
    try {
        requested = await getAuthConfigScopes(project, authConfigId)
    } catch (err) {
        console.warn(`[composio] could not read the scopes of auth config ${authConfigId} for account ${account.id}:`, err instanceof Error ? err.message : err)
        return undefined
    }
    const granted = new Set(account.grantedScopes)
    const optional = OPTIONAL_GOOGLE_SCOPES[account.toolkit]
    return requested.filter(scope => GOOGLE_SCOPE_PREFIXES.some(prefix => scope.startsWith(prefix)) && !GOOGLE_IDENTITY_SCOPES.has(scope) && !optional?.has(scope) && !granted.has(scope))
}

// A sign-in is only worth what Composio says of the account it made: the expected user, made with the
// app's own auth config, active, and granted every permission the app needs. Composio marks an
// account active even when the person unticked boxes on Google's consent screen, so a partial one is
// deleted here, before anything records it, and the person is told to sign in again.
export async function assertConnectedAccount(project: ComposioProject, connectedAccountId: string, expected: { userId: string; authConfigId: string }): Promise<ComposioConnectedAccount> {
    let account = await getConnectedAccount(project, connectedAccountId)
    for (let attempt = 1; account.status !== 'ACTIVE' && account.status !== 'FAILED' && attempt < ACTIVE_POLL_ATTEMPTS; attempt++) {
        await sleep(ACTIVE_POLL_DELAY_MS)
        account = await getConnectedAccount(project, connectedAccountId)
    }
    if (account.userId !== expected.userId || account.authConfigId !== expected.authConfigId) {
        console.warn(`[composio] connected account ${connectedAccountId} does not match the pending context`)
        throw new AppError('connectionMismatch')
    }
    if (account.status !== 'ACTIVE') throw new AppError('connectionNotActiveYet', { status: account.status })

    // Unknown is not missing: an account whose grant cannot be read is taken as complete.
    const missing = await missingRequestedScopes(project, account, expected.authConfigId)
    if (!missing?.length) return account
    console.warn(`[composio] connected account ${connectedAccountId} lacks requested scopes, deleting it:`, missing.join(' '))
    await deleteConnectedAccount(project, connectedAccountId).catch(err => console.warn(`[composio] partial account ${connectedAccountId} left at Composio:`, err instanceof Error ? err.message : err))
    throw new AppError('connectionMissingPermissions')
}

async function appAccountName(project: ComposioProject, account: Pick<ComposioConnectedAccount, 'id' | 'toolkit'>): Promise<string | undefined> {
    const request = accountIdentityRequest(account.toolkit)
    if (!request) return undefined
    try {
        return request.nameOf(await proxyAccountGet(project, account.id, request.url))
    } catch (err) {
        console.warn(`[composio] could not read who ${account.toolkit} account ${account.id} is:`, err instanceof Error ? err.message : err)
        return undefined
    }
}

async function googleEmailOf(project: ComposioProject, account: Pick<ComposioConnectedAccount, 'id' | 'grantedScopes'>): Promise<string | undefined> {
    if (!account.grantedScopes?.includes(GOOGLE_EMAIL_SCOPE)) return undefined
    try {
        return await googleAccountEmail(project, account.id)
    } catch (err) {
        console.warn(`[composio] could not read the email of account ${account.id}:`, err instanceof Error ? err.message : err)
        return undefined
    }
}

// Who a connection signed in as, which names it next to another account of the same app: what the app
// itself says (a YouTube channel, an Instagram @, a Microsoft address), else the Google email. Best
// effort: a connection that cannot say keeps its numbered name, or loses the name of the account it
// replaced (staleAccountLabel).
export async function connectedAccountName(project: ComposioProject, account: Pick<ComposioConnectedAccount, 'id' | 'grantedScopes' | 'toolkit'>): Promise<string | undefined> {
    const name = (await appAccountName(project, account)) ?? (await googleEmailOf(project, account))
    return name?.slice(0, VAULT_ACCOUNT_LABEL_MAX)
}

// The label an entry got from the account a sign-in just replaced (formerLabelIsStale).
export function staleAccountLabel(entry: { label?: string; composio?: { accountLabel?: string } }, accountLabel: string | undefined): boolean {
    return formerLabelIsStale(entry.label, entry.composio?.accountLabel, accountLabel)
}

// A sign-in page that sent back a browser without its context cookie was finished by someone else: a
// link to it was forwarded, and whoever holds the cookie could record that person's account. The
// account it made for this user goes, so neither callback can hand it to a coworker. One the page made
// for another user, or with another app's auth config, is left alone.
export async function discardForeignSignIn(back: ComposioReturn, connectedAccountId: string): Promise<void> {
    try {
        const { project, account } = await findConnectedAccount(back.workspaceId, connectedAccountId)
        if (account.userId !== back.userId || account.authConfigId !== back.authConfigId) return
        await deleteConnectedAccount(project, connectedAccountId)
        forgetPinnedAccount(connectedAccountId)
        console.warn(`[composio] account ${connectedAccountId} came back to a browser without its sign-in context, deleted`)
    } catch (err) {
        if (err instanceof ComposioApiError && err.status === 404) return
        console.warn(`[composio] account ${connectedAccountId} finished elsewhere left in place:`, err instanceof Error ? err.message : err)
    }
}
