import 'server-only'

import type { EngineConnection } from '@/lib/engine/types'
import { getWorkspaceConnection, NoEngineError } from './workspace-engine.service'

const NO_MACHINE = 'This workspace has no machine yet: it gets one with its first coworker. Create one with create_agent first.'

// The machine of the workspace behind an MCP key, or a refusal the calling model can act on.
export async function workspaceMachine(workspaceId: number): Promise<EngineConnection> {
    try {
        return await getWorkspaceConnection(workspaceId)
    } catch (err) {
        if (err instanceof NoEngineError) throw new Error(NO_MACHINE)
        throw err
    }
}
