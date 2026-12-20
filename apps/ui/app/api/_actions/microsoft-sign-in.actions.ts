'use server'

import type { MicrosoftSignInStart, MicrosoftSignInStatus } from '@rerun/contracts'

import { requirePermission } from '@/app/api/_auth/permissions'
import { NoPlanError } from '@/app/api/_services/capacity.service'
import { cancelMicrosoftSignIn, openedMicrosoftSignIn, readMicrosoftSignIn, startMicrosoftSignIn } from '@/app/api/_services/microsoft-sign-in.service'
import { mintMicrosoftSignIn, openMicrosoftSignIn } from '@/lib/engine/sign-in-ticket'
import { refusal, refusalOf, type ActionRefusal } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// A Microsoft 365 Copilot licence signs in with the device code flow: the person types a short code on
// Microsoft's own page in their own browser (two-step included), while the machine polls for the approval
// and makes the connection. The hub hands out a sealed ticket naming the machine's sign-in, then reads
// where it stands. Admins only, as every other change to the AI providers.

type Started = { ok: true } & MicrosoftSignInStart
type Refused = { ok: false } & ActionRefusal & { reason?: 'no_plan' }

function signInIdOf(ticket: string, userId: string, workspaceId: number): string | undefined {
    try {
        return openMicrosoftSignIn(ticket, userId, workspaceId).signInId
    } catch {
        return undefined
    }
}

export async function startMicrosoftSignInAction({ connectionId, previousTicket }: { connectionId?: string; previousTicket?: string } = {}): Promise<Started | Refused> {
    try {
        await requireFeatureContext('aiProviders')
        const { workspace, userId } = await requirePermission('ai.providers', 'adminOnlyAiProviders')
        const previousSignInId = previousTicket ? signInIdOf(previousTicket, userId, workspace.id) : undefined
        const start = await startMicrosoftSignIn(workspace.id, { connectionId, previousSignInId })
        return { ok: true, ticket: mintMicrosoftSignIn(userId, workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    } catch (err) {
        if (err instanceof NoPlanError) return { ok: false, ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

export async function pollMicrosoftSignInAction(ticket: string): Promise<({ ok: true } & MicrosoftSignInStatus) | ({ ok: false } & ActionRefusal)> {
    try {
        const { workspace, userId } = await requirePermission('ai.providers', 'adminOnlyAiProviders')
        return { ok: true, ...(await readMicrosoftSignIn(workspace.id, openedMicrosoftSignIn(ticket, userId, workspace.id))) }
    } catch (err) {
        return { ok: false, ...refusalOf(err, 'signInDidNotGoThrough') }
    }
}

// The dialog closed before the sign-in ended: the machine lets it go now rather than in fifteen minutes.
export async function cancelMicrosoftSignInAction(ticket: string): Promise<void> {
    try {
        const { workspace, userId } = await requirePermission('ai.providers', 'adminOnlyAiProviders')
        const signInId = signInIdOf(ticket, userId, workspace.id)
        if (signInId) await cancelMicrosoftSignIn(workspace.id, signInId)
    } catch {
        // Nothing to undo: the machine lets the sign-in go on its own.
    }
}
