import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import type { AlertHeadSubject } from '@/components/og/AlertEmailHead'
import { categoryColors, PLAN_COLORS } from '@/lib/band-colors'

import type { AlertHeadState } from './alert-head'

const RED = ['#3b0d0d', '#ef4444', '#fca5a5', '#b91c1c']
const AMBER = ['#2b1a05', '#f59e0b', '#fde68a', '#b45309']
const NEUTRAL = ['#18181b', '#52525b', '#a1a1aa', '#3f3f46']
const STATE_COLORS: Record<AlertHeadState, string[]> = { signedOut: RED, failed: RED, approval: AMBER, notice: AMBER }

// The API keys wear the colours of the plan of the same house.
const SAME_HOUSE: Record<string, OfferedPlan> = { openai: 'codex', anthropic: 'claude', google: 'antigravity', azure: 'microsoft' }

// The colours of the band behind the head of an alert email, its back first.
export function alertHeadGround(subject: AlertHeadSubject, state: AlertHeadState): string[] {
    if (subject.kind === 'state') return STATE_COLORS[state]
    if (subject.kind === 'app') return categoryColors(subject.category)
    return PLAN_COLORS[(SAME_HOUSE[subject.provider] ?? subject.provider) as OfferedPlan] ?? NEUTRAL
}
