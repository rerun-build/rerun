'use client'

import { cancelMicrosoftSignInAction, pollMicrosoftSignInAction, startMicrosoftSignInAction } from '@/app/api/_actions/microsoft-sign-in.actions'
import type { Refusal } from '@/hooks/useErrorText'
import type { AiConnectionSurface } from '@rerun/analytics'
import type { MicrosoftSignInStart } from '@rerun/contracts'
import { useEffect, useRef } from 'react'

import { useDeviceCodeSignIn, type DeviceCodeSignIn } from './use-device-code-sign-in'
import type { GrokSignInTarget } from './use-grok-device-auth'

export type MicrosoftDeviceAuth = DeviceCodeSignIn<MicrosoftSignInStart>

type ConnectedHandler = (connectionId: string) => Promise<{ success: boolean } & Refusal>

// Where the machine's sign-in landed, read every poll. The states the machine goes through: `waiting`
// for the approval, `connecting` while it reads the licence, `connected`, or `failed` with a code.
const MICROSOFT_STATUS_REFUSAL: Record<string, string> = {
    declined: 'microsoftSignInDenied',
    code_blocked: 'microsoftCodeBlocked',
    account_already_connected: 'microsoftAccountAlreadyConnected',
    expired: 'microsoftSignInExpired',
    code_refused: 'microsoftCodeRefused',
}

// What ends the wait for good: a sign-in Microsoft refused, or a refusal of the hub no retry changes.
const FINAL_REFUSALS: ReadonlySet<string> = new Set([...Object.values(MICROSOFT_STATUS_REFUSAL), 'microsoftNeedsUpdate', 'signInOtherProvider', 'noMachine', 'workspaceRestoring', 'adminOnlyAiProviders', 'trialToConnectModel', 'managedWorkspacePaused'])

// The person types a short code on Microsoft's own page while the machine polls for the approval and
// makes the connection. What comes back here is its id, never a token.
export function useMicrosoftSignIn(onConnected: ConnectedHandler, surface: AiConnectionSurface, target: GrokSignInTarget): MicrosoftDeviceAuth {
    const ticketRef = useRef<string | null>(null)
    const connectedRef = useRef(false)

    const auth = useDeviceCodeSignIn<MicrosoftSignInStart, string>({
        provider: 'microsoft',
        surface,
        start: async () => {
            const next = await startMicrosoftSignInAction({ connectionId: target.connectionId })
            if (!next.ok) return next
            const { ok: _ok, ...deviceCode } = next
            ticketRef.current = deviceCode.ticket
            return { ok: true, deviceCode }
        },
        poll: async ({ ticket }) => {
            const res = await pollMicrosoftSignInAction(ticket)
            if (!res.ok) return { status: 'error', error: res.error, code: res.code }
            if (res.state === 'connected' && res.connectionId) return { status: 'approved', approval: res.connectionId }
            if (res.state === 'failed') return { status: 'error', error: res.error ?? '', code: MICROSOFT_STATUS_REFUSAL[res.error ?? ''] ?? 'microsoftCodeRefused' }
            return { status: 'pending' }
        },
        apply: async connectionId => {
            connectedRef.current = true
            return onConnected(connectionId)
        },
        isFinalRefusal: refusal => FINAL_REFUSALS.has(refusal.code ?? ''),
    })

    // The machine keeps polling Microsoft until it is let go: a dialog closed before the sign-in ended
    // lets it go now rather than in fifteen minutes.
    useEffect(
        () => () => {
            if (ticketRef.current && !connectedRef.current) void cancelMicrosoftSignInAction(ticketRef.current)
        },
        []
    )

    return auth
}
