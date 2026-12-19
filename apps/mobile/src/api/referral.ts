import { mobileApi, type ReferralView } from '@rerun/contracts'

import { ApiError, hub, type Caller } from '@/api/client'

// null where the workspace cannot refer, or the caller does not run it.
export async function fetchReferral(caller: Caller): Promise<ReferralView | null> {
    try {
        return await hub(mobileApi.getReferral, caller)
    } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) return null
        throw err
    }
}
