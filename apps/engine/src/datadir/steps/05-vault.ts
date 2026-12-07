import { mkdir } from 'node:fs/promises'
import { chmodRegular } from './files.js'
import type { StepIo } from './io.js'
import { vaultDir } from './layout.js'

// Frozen: data-dir step 5, see `steps/io.ts`.
export async function vault(io: StepIo): Promise<void> {
    await mkdir(vaultDir(io.dataDir), { recursive: true, mode: 0o700 })
    await chmodRegular(vaultDir(io.dataDir), 0o700, 'dir')
}
