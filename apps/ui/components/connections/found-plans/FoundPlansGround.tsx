'use client'

import { CODEX_BAND_COLORS } from '@rerun/ui/shader-band'

import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { ShaderBand } from '@/components/ui/shader-band'

// Each provider's own colours, the same in both themes (a brand, not a state). Several plans at once
// speak for none of them: grey.
export const PLAN_COLORS: Record<OfferedPlan, string[]> = {
    claude: ['#A9472A', '#E08A6C', '#F5C2AC', '#C8623F'],
    codex: CODEX_BAND_COLORS,
    grok: ['#0B0B0C', '#48484A', '#A1A1A6', '#1C1C1E'],
    antigravity: ['#0F3E8C', '#4285F4', '#A8C7FF', '#1A5DC8'],
    kimi: ['#111113', '#3C3C42', '#A7A7AE', '#24242A'],
    microsoft: ['#0B3F78', '#2B88D8', '#9FCBF2', '#0F5CA8'],
    opencode: ['#1F1C1B', '#4A4543', '#9A918C', '#2E2A28'],
}
const SEVERAL_COLORS = ['#4B5563', '#9CA3AF', '#E5E7EB', '#6B7280']

export function FoundPlansGround({ plans }: { plans: OfferedPlan[] }) {
    return <ShaderBand colors={plans.length === 1 ? PLAN_COLORS[plans[0]] : SEVERAL_COLORS} />
}
