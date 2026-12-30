'use server'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { readFileAction } from '@/app/api/_actions/file.actions'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { readOrNothing } from '@/app/api/_services/read-or-nothing'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { supportsForemanAgent, supportsForemanCoworker, supportsForemanFiles } from '@/lib/engine/client'
import { assertForemanSessionId } from '@/lib/foreman/files'

/**
 * Backs the lightbox when the user opens a text attachment of a foreman conversation. The
 * conversation is an older client's way of addressing it: the file is in the Chief of Staff's folder
 * on the workspace's machine.
 */
export async function readForemanFileAction(sessionId: string, path: string): Promise<{ content: string; truncated: boolean }> {
    assertForemanSessionId(sessionId)
    return readFileAction(FOREMAN_AGENT_ID, path)
}

/**
 * Whether the foreman on the workspace's engine takes files in its own workspace. Boxes update on
 * their own schedule, and one that predates it answers 403 to every upload.
 */
export async function foremanEngineFilesAction(): Promise<boolean> {
    try {
        const ctx = await requireWorkspaceContext()
        return await supportsForemanFiles(await getWorkspaceConnection(ctx.workspace.id))
    } catch {
        return false
    }
}

// What the workspace's machine opens on the Chief of Staff's card: its own things (`card`), and the
// screens of a coworker's card besides (`agent`: its activity and its settings).
export async function foremanCoworkerAction(): Promise<{ card: boolean; agent: boolean }> {
    return readOrNothing(
        async () => {
            const ctx = await requireWorkspaceContext()
            const conn = await getWorkspaceConnection(ctx.workspace.id)
            const [card, agent] = await Promise.all([supportsForemanCoworker(conn), supportsForemanAgent(conn)])
            return { card, agent }
        },
        { card: false, agent: false },
    )
}
