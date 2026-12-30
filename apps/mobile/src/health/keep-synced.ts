import { HEALTH_KINDS } from '@rerun/contracts'
import { AppState } from 'react-native'

import { supabase } from '@/auth/supabase'

import { wakeForHealth } from './background'
import { healthReader } from './reader'
import { readSharedHere } from './shared-here'
import { syncDueHealth } from './sync'

// After sharing starts, changes or stops, and at each launch: the phone wakes the app for what is shared,
// and for nothing once nobody is signed in.
export async function followSharedHealth(userId: string | null): Promise<void> {
    if (!healthReader) return
    const shared = userId ? Object.values(await readSharedHere(userId)) : []
    const kinds = HEALTH_KINDS.filter(kind => shared.some(workspace => workspace.kinds.includes(kind)))
    await wakeForHealth(kinds.length > 0 ? kinds : null)
}

// Imported by the entry of the app, so it runs at the top of every launch, the background ones included.
if (healthReader) {
    let followed: string | null | undefined
    supabase.auth.onAuthStateChange((_event, session) => {
        const userId = session?.user.id ?? null
        if (userId === followed) return
        followed = userId
        // Out of the listener: supabase-js holds its lock while it runs.
        setTimeout(() => {
            followSharedHealth(userId).catch(error => console.warn('[health] not followed', error))
            void syncDueHealth()
        }, 0)
    })
    AppState.addEventListener('change', state => {
        if (state === 'active') void syncDueHealth()
    })
}
