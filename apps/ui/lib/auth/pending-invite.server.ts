import 'server-only'

import type { Database } from '@/app/api/database.types'
import { accountEmails } from '@/lib/auth/account-emails'
import { IN_BROWSER_PARAM } from '@/lib/auth/pending-invite'
import { requestHostScope } from '@/lib/brand/host-scope'
import { opensOnHost } from '@/lib/workspace/host-workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import type { User } from '@supabase/supabase-js'

// As long as the pending-invite cookie, which the browser that opened the invitation keeps.
const SIGN_IN_WINDOW_MS = 30 * 60 * 1000

const inBrowser = (token: string) => `/invite/${encodeURIComponent(token)}?${IN_BROWSER_PARAM}=1`

// Someone leaves an invitation's page to sign in in a browser: the hub remembers it on the invitation.
export async function rememberSignInAskedFor(token: string): Promise<void> {
    const supabase = createServiceRoleClient()
    const { error } = await supabase
        .from('workspace_invitations')
        .update<Database['public']['Tables']['workspace_invitations']['Update']>({ sign_in_asked_at: new Date().toISOString() })
        .eq('token', token)
        .eq('status', 'pending')
    if (error) console.error('[invite] remembering the sign-in failed', error)
}

// The sign-in link often opens in another browser than the invitation, without its cookie: the
// invitation the account was on its way to is found again from its addresses, if it asked to sign in a
// moment ago, and opened in the browser, which the person chose over the app. Undefined when there is none.
export async function invitationAwaitingSignIn(account: User): Promise<string | undefined> {
    const emails = accountEmails(account)
    if (emails.length === 0) return undefined
    const supabase = createServiceRoleClient()
    const now = Date.now()
    const { data: invites, error } = await selectMany(
        supabase,
        'workspace_invitations',
        ['token', 'workspace_id'] as const,
        { email: emails, status: 'pending', expires_at: { gt: new Date(now).toISOString() }, sign_in_asked_at: { gte: new Date(now - SIGN_IN_WINDOW_MS).toISOString() } },
        { column: 'sign_in_asked_at', ascending: false }
    )
    if (error) console.error('[invite] reading the invitations awaiting a sign-in failed', error)
    if (!invites?.length) return undefined

    const scope = await requestHostScope()
    if (!scope) return inBrowser(invites[0].token)
    const { data: workspaces, error: workspacesError } = await selectMany(supabase, 'workspaces', ['id', 'organization_id'] as const, { id: invites.map(invite => invite.workspace_id) })
    if (workspacesError) console.error('[invite] reading the workspaces of the invitations awaiting a sign-in failed', workspacesError)
    const onThisHost = invites.find(invite => opensOnHost(scope, workspaces?.find(workspace => workspace.id === invite.workspace_id)?.organization_id ?? null))
    return onThisHost ? inBrowser(onThisHost.token) : undefined
}
