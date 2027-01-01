import { bestEffort } from '@rerun/contracts'
import type { Database } from '@rerun/db/types'
import { createClient, type Session } from '@supabase/supabase-js'
import { AppState } from 'react-native'

import { AUTH_FLOW_TYPE } from '@/auth/auth-flow'
import { refreshFetch } from '@/auth/refresh-fetch'
import { secureStorage } from '@/auth/secure-storage'
import { environment } from '@/config/environment'

// The name supabase-js gives it by default, written here to read the session without asking Supabase.
// Another name would sign every phone out.
const SESSION_KEY = `sb-${new URL(environment.supabaseUrl).hostname.split('.')[0]}-auth-token`

export const supabase = createClient<Database>(environment.supabaseUrl, environment.supabasePublishableKey, {
    auth: { storage: secureStorage, storageKey: SESSION_KEY, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: AUTH_FLOW_TYPE },
    global: { fetch: refreshFetch((input, init) => fetch(input, init)) },
})

// The session as the phone keeps it, its token expired or not: supabase-js answers none while it cannot refresh it.
export async function readStoredSession(): Promise<Session | null> {
    const raw = await secureStorage.getItem(SESSION_KEY)
    return raw === null ? null : (JSON.parse(raw) as Session)
}

// supabase-js leaves the session on the phone when it cannot reach Supabase to close it.
export function forgetStoredSession(): Promise<void> {
    return secureStorage.removeItem(SESSION_KEY)
}

// supabase-js hands Realtime a new token on SIGNED_IN and TOKEN_REFRESHED only. A session raised to
// aal2 by an authenticator code would leave every channel on its aal1 token, which the
// two_step_required policies let read nothing (RER-1599).
supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'MFA_CHALLENGE_VERIFIED' && session) bestEffort(supabase.realtime.setAuth(session.access_token), 'mobile.realtime.setAuth')
})

// The refresh timer does not run while iOS holds the app in the background, so a token can expire
// there: the refresh restarts, and catches up, as soon as the app is in front again.
AppState.addEventListener('change', state => {
    if (state === 'active') supabase.auth.startAutoRefresh()
    else supabase.auth.stopAutoRefresh()
})
