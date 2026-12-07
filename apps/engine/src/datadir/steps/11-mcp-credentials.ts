import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chmodRegular } from './files.js'
import type { StepIo } from './io.js'

// Frozen: data-dir step 11, see `steps/io.ts`.
export async function mcpCredentials(io: StepIo): Promise<void> {
    const dir = resolve(io.dataDir, 'mcp-credentials')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await chmodRegular(dir, 0o700, 'dir')
}
