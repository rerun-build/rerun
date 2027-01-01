'use client'

import { useState } from 'react'

import { dropWebPush } from '@/lib/notifications/web-push'
import { createClient } from '@/supabase/client'

// Leaves the account of this browser for the one `email` names, then comes back to `next`, this page when none is
// given. `beforeSignIn` runs as the person leaves for the sign-in.
export function useSwitchAccount() {
    const [switching, setSwitching] = useState(false)

    const switchTo = async (email: string, { next, beforeSignIn }: { next?: string; beforeSignIn?: () => Promise<void> } = {}) => {
        setSwitching(true)
        await beforeSignIn?.().catch(error => console.warn('[invite] remembering the sign-in failed', error))
        await dropWebPush()
        await createClient().auth.signOut({ scope: 'local' })
        window.location.href = `/auth?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next ?? window.location.pathname)}`
    }

    return { switching, switchTo }
}
