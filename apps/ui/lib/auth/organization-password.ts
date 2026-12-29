import type { SupabaseClient, User } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'

// The password an organization lets its clients set (RER-1878), as `@rerun/cloud/organizations.server`
// and its self-hosted twin both answer for it.
export type OrganizationPassword = { setAt: string | null }
// What Supabase turns down in a password it is asked to write: the one already set, one it judges weak
// (leaked-password protection), or one it wants a recent sign-in for ("Secure password change").
export type PasswordWriteRefusal = 'same' | 'weak' | 'reauthenticate'
export type PasswordSave = 'saved' | 'unavailable' | 'invalid' | PasswordWriteRefusal
export type PasswordSignIn = 'signed_in' | 'wrong' | 'too_many'
export type PasswordSignInAsk = { organizationId: string; email: string; ip: string }

// Writes the password with the caller's own client: Supabase keeps the session that writes it, where
// the service role would close every session of the account.
export type PasswordWrite = (password: string) => Promise<PasswordWriteRefusal | null>

const WRITE_REFUSALS: Record<string, PasswordWriteRefusal> = { same_password: 'same', weak_password: 'weak', reauthentication_needed: 'reauthenticate' }

export function passwordWriterOf(supabase: SupabaseClient<Database>): PasswordWrite {
    return async password => {
        const { error } = await supabase.auth.updateUser({ password })
        if (!error) return null
        const refusal = error.code ? WRITE_REFUSALS[error.code] : undefined
        if (refusal) return refusal
        throw new Error(error.message)
    }
}

// What the password grant answered: the account and the token of the session it opened, `throttled`
// when Supabase's own pace refused it (every try comes from the hub, so that pace is shared).
export type PasswordGrant = { user: User; accessToken: string } | 'throttled' | null
