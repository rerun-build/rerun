import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chmodRegular, listDirOrEmpty } from './files.js'
import type { StepIo } from './io.js'
import { agentsDir, configPath, isPathSegment, mcpDir } from './layout.js'

// Frozen: data-dir step 4, see `steps/io.ts`.

async function listAgentFolders(root: string): Promise<string[]> {
    const folders: string[] = []
    for (const name of await listDirOrEmpty(agentsDir(root))) {
        if (!isPathSegment(name)) continue
        const info = await lstat(resolve(agentsDir(root), name)).catch(() => null)
        if (info?.isDirectory()) folders.push(name)
    }
    return folders
}

export async function secretFileModes(io: StepIo): Promise<void> {
    for (const id of await listAgentFolders(io.dataDir)) {
        await chmodRegular(configPath(io.dataDir, id), 0o600, 'file')
        const mcp = mcpDir(io.dataDir, id)
        for (const name of await listDirOrEmpty(mcp)) {
            if (name.endsWith('.json')) await chmodRegular(resolve(mcp, name), 0o600, 'file')
        }
        await chmodRegular(mcp, 0o700, 'dir')
    }
}
