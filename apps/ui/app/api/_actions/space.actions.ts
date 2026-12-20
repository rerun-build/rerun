'use server'

import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { actorFromContext, requireLightSessionActor } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { createBox, deleteBox, renameBox } from '@/app/api/_services/box.service'
import type { SpaceSide } from '@/lib/board/space-layout'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// Server Actions can't surface thrown error messages in production: Next.js
// redacts them to a generic "an error occurred in the Server Components render"
// digest. So these actions return the error as a serializable value instead,
// and the client re-throws it (where the real message survives) for the UI.
// A refusal may carry an `errors` code the screen translates (lib/i18n/action-error.ts).
export type ActionResult<T = unknown> = ({ ok: true } & T) | ActionFailure

export async function claimSpaceAction(params: { workspaceId: number; name?: string | null; from?: { spaceId: string; side: SpaceSide } }): Promise<ActionResult<{ spaceId: string; colStart: number; rowStart: number }>> {
    try {
        await requireFeatureContext('createCoworkers')
        // Trust the session for the workspace, not the client-supplied workspaceId.
        const ctx = await requireWorkspaceContext()
        return await createBox({ workspaceId: ctx.workspace.id, userId: ctx.userId, actor: actorFromContext(ctx), name: params.name, from: params.from })
    } catch (err) {
        return failureOf(err, 'createBoxFailed')
    }
}

export async function renameSpaceAction(spaceId: string, newName: string): Promise<void> {
    await requireFeatureContext('createCoworkers')
    await renameBox(await requireLightSessionActor(), spaceId, newName)
}

export async function deleteSpaceAction(spaceId: string): Promise<ActionResult> {
    try {
        await requireFeatureContext('createCoworkers')
        await deleteBox(await requireLightSessionActor(), spaceId)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'deleteBoxFailed')
    }
}
