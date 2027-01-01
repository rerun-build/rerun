'use client'

import { clearSessionHintCookie } from '@rerun/contracts/browser'
import { useRouter } from 'next/navigation'
import { createContext, useContext } from 'react'

import { resetCrisp } from '@/lib/crisp'
import { dropWebPush } from '@/lib/notifications/web-push'
import { routes } from '@/lib/routes'
import { createClient } from '@/supabase/client'

// What signing out does instead, for the demo of the console, which has no session.
export const SignOutContext = createContext<(() => Promise<void>) | null>(null)

// The console has no session provider: the same way out as the app's (`SessionProvider`).
export function useConsoleSignOut() {
    const router = useRouter()
    const instead = useContext(SignOutContext)
    if (instead) return instead
    return async () => {
        await dropWebPush()
        await createClient().auth.signOut({ scope: 'local' })
        resetCrisp()
        clearSessionHintCookie()
        router.push(routes.auth)
    }
}
