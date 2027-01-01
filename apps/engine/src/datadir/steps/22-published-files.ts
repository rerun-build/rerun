import { mkdir, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'
import { agentsDir } from './layout.js'

// Frozen: data-dir step 22, see `steps/io.ts`.
export async function publishedFiles(io: StepIo): Promise<void> {
    const root = agentsDir(io.dataDir)
    const entries = await readdir(root, { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return []
        throw err
    })
    for (const entry of entries) {
        if (entry.isDirectory()) await mkdir(resolve(root, entry.name, 'published'), { recursive: true })
    }
}
