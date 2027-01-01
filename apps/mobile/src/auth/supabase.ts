import { bestEffort } from '@rerun/contracts'
import type { Database } from '@rerun/db/types'
import { createClient } from '@supabase/supabase-js'
import { AppState } from 'react-native'

import { AUTH_FLOW_TYPE } from '@/auth/auth-flow'
import { refreshFetch } from '@/auth/refresh-fetch'
import { secureStorage } from '@/auth/secure-storage'
import { environment } from '@/config/environment'

export const supabase = createClient<Database>(environment.supabaseUrl, environment.supabasePublishableKey, {
    auth: { storage: secureStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: AUTH_FLOW_TYPE },
    global: { fetch: refreshFetch((input, init) => fetch(input, init)) },
})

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
