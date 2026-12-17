'use client'

import { cancelKimiSignInAction, pollKimiSignInAction, startKimiSignInAction } from '@/app/api/_actions/workspace-connection.actions'
import type { Refusal } from '@/hooks/useErrorText'
import type { AiConnectionSurface } from '@rerun/analytics'
import type { KimiSignInStart } from '@rerun/contracts'
import { useEffect, useRef } from 'react'

import type { GrokSignInTarget } from './use-grok-device-auth'
import { useDeviceCodeSignIn, type DeviceCodeSignIn } from './use-device-code-sign-in'

export type KimiSignIn = DeviceCodeSignIn<KimiSignInStart>

type ConnectedHandler = (connectionId: string) => Promise<{ success: boolean } & Refusal>

// What ends the wait for good: the machine's answer, or a refusal of the hub no retry changes.
const FINAL_REFUSALS: ReadonlySet<string> = new Set([
    'kimiSignInExpired',
    'kimiAccountAlreadyConnected',
    'kimiSignInBusy',
    'kimiRuntimeUnavailable',
    'kimiNeedsUpdate',
    'signInOtherProvider',
    'noMachine',
    'workspaceRestoring',
    'adminOnlyAiProviders',
    'trialToConnectModel',
    'managedWorkspacePaused',
])

// The machine runs Kimi's sign-in: it hands out a code the person approves on kimi.ai, and stores the
// connection itself on the poll that finds it approved. What comes back here is its id, never a token.
// A new code lets the previous one go, and so does a screen closed before Kimi approved.
export function useKimiSignIn(onConnected: ConnectedHandler, surface: AiConnectionSurface, target: GrokSignInTarget): KimiSignIn {
    const ticketRef = useRef<string | null>(null)
    const connectedRef = useRef(false)

    useEffect(
        () => () => {
            if (ticketRef.current && !connectedRef.current) void cancelKimiSignInAction(ticketRef.current)
        },
        []
    )

    return useDeviceCodeSignIn<KimiSignInStart, string>({
        provider: 'kimi',
        surface,
        reservePage: true,
        start: async () => {
            const next = await startKimiSignInAction(ticketRef.current ?? undefined)
            if (!next.ok) return next
            const { ok: _ok, ...deviceCode } = next
            ticketRef.current = deviceCode.ticket
            return { ok: true, deviceCode }
        },
        poll: async ({ ticket }) => {
            const res = await pollKimiSignInAction({ ticket, ...target })
            if (res.status === 'connected') {
                connectedRef.current = true
                return { status: 'approved', approval: res.connectionId }
            }
            return res
        },
        apply: onConnected,
        isFinalRefusal: refusal => FINAL_REFUSALS.has(refusal.code ?? '') || refusal.reason === 'no_plan',
    })
}
