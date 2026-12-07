'use client'

import type { Refusal } from '@/hooks/useErrorText'
import { pollCodexDeviceAuthAction, startCodexDeviceAuthAction } from '@/app/api/_actions/workspace-connection.actions'
import type { AiConnectionSurface } from '@rerun/analytics'
import { useDeviceCodeSignIn, type DeviceCodeSignIn } from './use-device-code-sign-in'

type PendingCodexAuth = { deviceAuthId: string; userCode: string; verificationUrl: string; pollIntervalMs: number; expiresAt: number }

export type CodexDeviceAuth = DeviceCodeSignIn<PendingCodexAuth>

type KeysHandler = (keys: Record<string, string>) => Promise<{ success: boolean } & Refusal>

// Codex has no pasteable token: the user types a short code on OpenAI's own page while we poll for
// the approval. The direction of the code is the reverse of Claude's — we hand one out instead of
// taking one in. Every refusal of the poll is final: OpenAI's answer comes back as the keys themselves.
export function useCodexDeviceAuth(onKeys: KeysHandler, surface: AiConnectionSurface): CodexDeviceAuth {
    return useDeviceCodeSignIn<PendingCodexAuth, Record<string, string>>({
        provider: 'codex',
        surface,
        start: async () => {
            const next = await startCodexDeviceAuthAction()
            if (!next.ok) return next
            const { ok: _ok, ...deviceCode } = next
            return { ok: true, deviceCode }
        },
        poll: async ({ deviceAuthId, userCode }) => {
            const res = await pollCodexDeviceAuthAction(deviceAuthId, userCode)
            return res.status === 'ok' ? { status: 'approved', approval: res.keys } : res
        },
        apply: onKeys,
        isFinalRefusal: () => true,
    })
}
