'use client'

import type { AiConnectionSurface } from '@rerun/analytics'

import type { SubscriptionProvider } from '@/components/agent/ModelPickerProviders'
import { useClaudeOAuth } from '@/components/connections/use-claude-oauth'
import { useCodexDeviceAuth } from '@/components/connections/use-codex-device-auth'
import { useGrokDeviceAuth, type GrokSignInTarget } from '@/components/connections/use-grok-device-auth'
import { useAntigravitySignIn } from '@/components/connections/use-antigravity-sign-in'
import { useKimiSignIn } from '@/components/connections/use-kimi-sign-in'
import { useMicrosoftSignIn } from '@/components/connections/use-microsoft-sign-in'

import { ChatGptPlanSteps } from './ChatGptPlanSteps'
import { ClaudePlanSteps } from './ClaudePlanSteps'
import { DeviceCodePlanSteps } from './DeviceCodePlanSteps'
import { AntigravityPlanSteps } from './AntigravityPlanSteps'
import type { TrackStep } from './ForemanTrack'

type MutationResult = { success: boolean; error?: string }

type PlanConnectProps = {
    provider: SubscriptionProvider
    // Where the token lands: a new connection, or an existing one signed in again.
    onKeys: (keys: Record<string, string>) => Promise<MutationResult>
    // Grok's sign-in is stored by the hub itself, a Google AI or Kimi Code plan's by the machine: the caller only
    // learns which connection holds it, and says up front where it should land.
    onSignedIn: (connectionId: string) => Promise<MutationResult>
    target: GrokSignInTarget
    surface: AiConnectionSurface
    lastStep: (linked: boolean) => TrackStep
    // Where the warning about a Google AI plan leads instead: the page of a Google API key.
    onUseKey?: () => void
}

export function PlanConnect({ provider, ...props }: PlanConnectProps) {
    if (provider === 'grok') return <GrokPlanConnect {...props} />
    if (provider === 'antigravity') return <AntigravityPlanConnect {...props} />
    if (provider === 'kimi') return <KimiPlanConnect {...props} />
    if (provider === 'microsoft') return <MicrosoftPlanConnect {...props} />
    return provider === 'claude' ? <ClaudePlanConnect {...props} /> : <ChatGptPlanConnect {...props} />
}

type ProviderConnectProps = Omit<PlanConnectProps, 'provider'>

function ClaudePlanConnect({ onKeys, surface, lastStep }: ProviderConnectProps) {
    const oauth = useClaudeOAuth(onKeys, surface)
    return <ClaudePlanSteps oauth={oauth} lastStep={lastStep} />
}

function ChatGptPlanConnect({ onKeys, surface, lastStep }: ProviderConnectProps) {
    const auth = useCodexDeviceAuth(onKeys, surface)
    return <ChatGptPlanSteps auth={auth} lastStep={lastStep} />
}

function GrokPlanConnect({ onSignedIn, target, surface, lastStep }: ProviderConnectProps) {
    const auth = useGrokDeviceAuth(onSignedIn, surface, target)
    return <DeviceCodePlanSteps provider="grok" auth={auth} lastStep={lastStep} />
}

function MicrosoftPlanConnect({ onSignedIn, target, surface, lastStep }: ProviderConnectProps) {
    const auth = useMicrosoftSignIn(onSignedIn, surface, target)
    return <DeviceCodePlanSteps provider="microsoft" auth={auth} lastStep={lastStep} />
}

function AntigravityPlanConnect({ onSignedIn, target, surface, lastStep, onUseKey }: ProviderConnectProps) {
    const auth = useAntigravitySignIn(onSignedIn, surface, target)
    return <AntigravityPlanSteps auth={auth} lastStep={lastStep} onUseKey={onUseKey} />
}

function KimiPlanConnect({ onSignedIn, target, surface, lastStep }: ProviderConnectProps) {
    const auth = useKimiSignIn(onSignedIn, surface, target)
    return <DeviceCodePlanSteps provider="kimi" auth={auth} lastStep={lastStep} />
}
