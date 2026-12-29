import 'server-only'
import { assertRoutesOffered } from '@/app/api/_services/ai-connection.service'
import { syncCoworkerBoxes } from '@/app/api/_services/coworker-box.service'
import { findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { setBoxRoutes as engineSetBoxRoutes, setSpaceRoutes as engineSetSpaceRoutes, supportsBoxRoutes } from '@/lib/engine/client'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { reportBestEffortFailure, type BoxRoutes, type ModelRoute } from '@rerun/contracts'

// The Smart routing routes of a workspace and of its Boxes, as the web dialog, the board and the account
// tools write them.

export async function setWorkspaceRoutes(workspaceId: number, next: BoxRoutes): Promise<void> {
    await assertRoutesOffered(workspaceId, next.routes)
    await engineSetBoxRoutes(await getWorkspaceConnection(workspaceId), next)
}

// The routes of one Box of the workspace, null to send it back to the workspace's. A Box of another
// workspace reads as missing.
export async function setSpaceRoutes(workspaceId: number, spaceId: string, routes: ModelRoute[] | null): Promise<void> {
    const { data: space, error } = await selectMaybeSingle(createServiceRoleClient(), 'spaces', ['id'] as const, { id: spaceId, workspace_id: workspaceId })
    if (error) throw error
    if (!space) throw new AppError('boxNotFound')
    if (routes) await assertRoutesOffered(workspaceId, routes)
    await engineSetSpaceRoutes(await getWorkspaceConnection(workspaceId), spaceId, routes)
    // The engine finds a coworker's Box in the map the hub sends it, which a move may not have reached.
    if (routes) await syncCoworkerBoxes(workspaceId)
}

// A deleted Box takes its routes with it. A failure leaves an entry no coworker points to, which routes nothing.
export async function forgetSpaceRoutes(workspaceId: number, spaceId: string): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (engine && (await supportsBoxRoutes(engine.conn))) await engineSetSpaceRoutes(engine.conn, spaceId, null)
    } catch (err) {
        reportBestEffortFailure(err, 'routes.forgetSpace', { workspaceId, spaceId })
    }
}
