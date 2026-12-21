import { paidAppOfService, type PaidAppSlug } from '@rerun/contracts'

import type { Caller } from '@/api/client'
import { installService } from '@/api/services'
import { runConnect } from '@/lib/oauth-connect'

type AddOutcome = { status: 'added' } | { status: 'needs_config'; message: string } | { status: 'paid_app'; app: PaidAppSlug } | { status: 'web_only' } | { status: 'cancelled' } | { status: 'error'; message: string }

// A paid app picks its account on its own screen; one this build does not know, on the web.
const PAID_APP = 'app'

// Puts an app on a coworker: with the values typed for its method, then, when it asks for a sign-in,
// through the in-app browser. A thrown error stays the caller's to word.
export async function addService(caller: Caller, agentId: string, slug: string, values: Record<string, string>, authMethodId?: string): Promise<AddOutcome> {
    const result = await installService(caller, agentId, slug, values, authMethodId)
    if (result.status === 'installed') return { status: 'added' }
    if (result.status === 'needs_config') return { status: 'needs_config', message: result.message }
    if (result.pendingAuth === PAID_APP) {
        const app = paidAppOfService(slug)
        return app ? { status: 'paid_app', app } : { status: 'web_only' }
    }
    const outcome = await runConnect(caller, agentId, slug)
    return outcome.status === 'connected' ? { status: 'added' } : outcome
}
