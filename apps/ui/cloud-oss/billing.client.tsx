'use client'

import type { MachineReading, MachineSize } from '@rerun/contracts'
import type { WorkspaceManager } from '@/components/brand/useWorkspaceManager'
import type { SubscriptionProvider } from '@/components/agent/ModelPickerProviders'

// Nothing is sold in this build, so every surface that would sell or meter the plan renders
// nothing. Their callers only reach them on states a self-hosted workspace never takes.
export function BillingDialog() {
    return null
}

export function BillingPage() {
    return null
}

export function InvitePage() {
    return null
}

export function PostPaymentDialog(_props: { open: boolean; onOpenChange: (open: boolean) => void }) {
    return null
}

export function UpgradePill() {
    return null
}

export function TrialMoreTimeBanner() {
    return null
}

export function ResumePauseButton(_props: { variant?: 'default' | 'outline'; size?: 'sm'; onResumed?: () => void | Promise<void> }) {
    return null
}

export function CreditMeter(_props: { usedMicros: number; wholeMicros: number; trial: boolean; onOpen: () => void; onAdd?: () => void; manager?: WorkspaceManager | null; isMobile?: boolean }) {
    return null
}

export function CreditsUsageBar(_props: { usedMicros?: number | null; budgetMicros?: number | null; resetAt?: string | null; className?: string }) {
    return null
}

// A self-hosted server is the size of the machine it runs on: no reading of a size ever reaches them.
export function MachineUsage(_props: { size: MachineSize; diskGib: number; machine: MachineReading | null; className?: string }) {
    return null
}

export function MachineGauges(_props: { size: MachineSize; diskGib: number; machine: MachineReading | null; className?: string }) {
    return null
}

export function BudgetExhaustedNotice(_props: {
    onConnectProvider?: (provider: SubscriptionProvider) => void
    ownConnection?: { label: string; provider: string; onUse: () => void }
    preTrial?: boolean
    trialing?: boolean
    paused?: boolean
    noCredit?: boolean
    closed?: boolean
    lifetime?: boolean
    claudePlanOffered?: boolean
    manager?: WorkspaceManager | null
    coworker?: string
    onPaid?: () => void
    resuming?: boolean
    onResumeNow?: () => void
}) {
    return null
}

export function OnboardingTrialStep(_props: { onBack: () => void; waitlisted: boolean; userCount: number }) {
    return null
}

export async function startPlan(_source: 'template_cta' | 'agent_share' | 'billing_dialog' | 'ai_providers'): Promise<void> {}
