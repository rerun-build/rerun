import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { writeFileAtomic } from './files.js'
import type { StepIo } from './io.js'

// Frozen: data-dir step 20, see `steps/io.ts`. The routes of each Box, keyed by its id: none at first,
// every Box follows the workspace's routes.
export async function spaceRoutes(io: StepIo): Promise<void> {
    const dir = resolve(io.dataDir, 'connections')
    const target = resolve(dir, 'space-routes.json')
    if (existsSync(target)) return
    await mkdir(dir, { recursive: true })
    await writeFileAtomic(target, '{}\n')
}
