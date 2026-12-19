import { isAbsolute, relative } from 'node:path'
import type { WorkspaceFileRef } from '@rerun/contracts'
import { sharedDir, workspaceDir } from '../config/paths.js'
import { resolveWithinReal } from './sandbox.js'

export type FileScope = WorkspaceFileRef['scope']

const inside = (root: string, path: string) => isAbsolute(path) && !relative(root, path).startsWith('..')

// A path the model copied from a shared_ or fs_ listing, or from the shell, is absolute and names its
// own root, whatever scope it was given.
function scopeOf(agentId: string, path: string, scope: FileScope | undefined): FileScope {
    if (inside(sharedDir(), path)) return 'shared'
    if (inside(workspaceDir(agentId), path)) return 'agent'
    return scope ?? 'agent'
}

// The root a path lives under and the path inside it, once it is known not to leave that root.
export async function resolveScopedPath(agentId: string, path: string, requested: FileScope | undefined): Promise<{ scope: FileScope; root: string; absolute: string }> {
    const scope = scopeOf(agentId, path, requested)
    const root = scope === 'shared' ? sharedDir() : workspaceDir(agentId)
    return { scope, root, absolute: await resolveWithinReal(root, path) }
}
