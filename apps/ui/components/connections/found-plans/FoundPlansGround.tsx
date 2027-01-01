'use client'

import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { ShaderBand } from '@/components/ui/shader-band'
import { PLAN_COLORS } from '@/lib/band-colors'

// Several plans at once speak for none of them: grey.
const SEVERAL_COLORS = ['#4B5563', '#9CA3AF', '#E5E7EB', '#6B7280']

export function FoundPlansGround({ plans }: { plans: OfferedPlan[] }) {
    return <ShaderBand colors={plans.length === 1 ? PLAN_COLORS[plans[0]] : SEVERAL_COLORS} />
}
