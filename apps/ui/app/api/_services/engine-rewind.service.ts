import 'server-only'

import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { EngineRequestError, readEngineRewind } from '@/lib/engine/client'
import type { EngineRewind, EngineRewindQuery } from '@rerun/contracts'

export type WorkspaceRewindRead = { rewind: EngineRewind | null; failed: boolean }

// What the workspace's machine counted over a window. No machine, or an engine from before the Rewind
// (404), reads as nothing; `failed` is only a machine that did not answer, logged under `label`.
export async function readWorkspaceEngineRewind(workspaceId: number, query: EngineRewindQuery, label: string): Promise<WorkspaceRewindRead> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return { rewind: null, failed: false }
    try {
        return { rewind: await readEngineRewind(engine.conn, query), failed: false }
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) return { rewind: null, failed: false }
        console.error(`[${label}] the machine did not give its runs`, err)
        return { rewind: null, failed: true }
    }
}
