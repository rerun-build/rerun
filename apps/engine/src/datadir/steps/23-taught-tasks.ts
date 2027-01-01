import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { listAgentIdsOnDisk } from './files.js'
import type { StepIo } from './io.js'

// Frozen: data-dir step 23, see `steps/io.ts`.
export async function taughtTasks(io: StepIo): Promise<void> {
    for (const id of await listAgentIdsOnDisk(io.dataDir)) await mkdir(resolve(io.dataDir, 'agents', id, 'taught-tasks'), { recursive: true })
}
