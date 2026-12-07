'use client'

import { getReferralOverviewAction } from '@/ee/actions/referral.actions'
import type { ReferralOverview } from '@/ee/lib/billing/referral'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError } from '@/hooks/useErrorText'

export type Referrals = { overview: ReferralOverview | null; error: unknown; retry: () => void }

// Read once when the plan dialog opens: the overview row and the Refer a friend pane share it.
// `error` lets the pane say so, with a retry, instead of drawing its skeleton forever.
export function useReferrals(): Referrals {
    const { data, error, retry } = useActionRead('referrals', async () => {
        const result = await getReferralOverviewAction()
        if (!result.ok) throw new RefusalError(result)
        return result.overview
    })
    return { overview: data ?? null, error, retry }
}
