'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useSession } from '@/supabase/session/SessionProvider'
import { BILLING_ENABLED, isLifetimePlan } from '@rerun/cloud/billing'
import { isWhiteLabel } from '@rerun/contracts'

// Invite a friend is for a paying Stripe subscriber of Rerun itself: the months come off its invoices.
export function useCanRefer(): boolean {
    const { workspace } = useSession()
    const whiteLabel = isWhiteLabel(useBrand())
    const managed = useWorkspaceManager() !== null
    return !!workspace && BILLING_ENABLED && !whiteLabel && !managed && workspace.subscription_status === 'active' && !!workspace.stripe_customer_id && !isLifetimePlan(workspace)
}
