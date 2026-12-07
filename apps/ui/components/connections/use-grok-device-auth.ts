'use client'

import { pollGrokSignInAction, startGrokSignInAction } from '@/app/api/_actions/workspace-connection.actions'
import type { Refusal } from '@/hooks/useErrorText'
import type { AiConnectionSurface } from '@rerun/analytics'
import { GROK_SLOW_DOWN_STEP_MS, type GrokSignInStart } from '@rerun/contracts'
import { useDeviceCodeSignIn, type DeviceCodeSignIn } from './use-device-code-sign-in'

export type GrokDeviceAuth = DeviceCodeSignIn<GrokSignInStart>

// Where the approval lands: a new connection under a name, or the connection being signed in again.
export type GrokSignInTarget = { connectionId?: string; name?: string }

type ConnectedHandler = (connectionId: string) => Promise<{ success: boolean } & Refusal>

// What ends the wait for good: xAI's answer, or a refusal of the hub no retry changes.
const FINAL_REFUSALS: ReadonlySet<string> = new Set(['grokSignInDenied', 'grokSignInExpired', 'grokSignInNotStored', 'noMachine', 'workspaceRestoring', 'grokNeedsUpdate', 'signInOtherProvider', 'adminOnlyAiProviders', 'trialToConnectModel', 'managedWorkspacePaused'])

// The person types a short code on xAI's own page while the hub polls. Unlike Codex's flow, the hub
// stores the connection itself the moment xAI approves: what comes back here is its id, never a key.
export function useGrokDeviceAuth(onConnected: ConnectedHandler, surface: AiConnectionSurface, target: GrokSignInTarget): GrokDeviceAuth {
    return useDeviceCodeSignIn<GrokSignInStart, string>({
        provider: 'grok',
        surface,
        start: async () => {
            const next = await startGrokSignInAction()
            if (!next.ok) return next
            const { ok: _ok, ...deviceCode } = next
            return { ok: true, deviceCode }
        },
        poll: async ({ ticket }) => {
            const res = await pollGrokSignInAction({ ticket, ...target })
            if (res.status === 'connected') return { status: 'approved', approval: res.connectionId }
            if (res.status === 'pending') return { status: 'pending', slowDownMs: res.slowDown ? GROK_SLOW_DOWN_STEP_MS : 0 }
            return res
        },
        apply: onConnected,
        isFinalRefusal: refusal => FINAL_REFUSALS.has(refusal.code ?? '') || refusal.reason === 'no_plan',
    })
}
