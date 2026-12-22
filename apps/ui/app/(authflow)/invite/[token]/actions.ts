'use server'

import { rememberSignInAskedFor } from '@/lib/auth/pending-invite.server'

// Called as the invitation's page sends someone to sign in, never by its render: a link scanner that
// only loads the page leaves no trace to open the invitation from later.
export async function askSignInForInvitation(token: string): Promise<void> {
    if (typeof token !== 'string' || !token) return
    await rememberSignInAskedFor(token)
}
