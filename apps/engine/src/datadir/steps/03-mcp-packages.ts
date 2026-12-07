import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'

// Frozen: data-dir step 3, see `steps/io.ts`.
export async function mcpPackages(io: StepIo): Promise<void> {
    await mkdir(resolve(io.dataDir, 'mcp-packages'), { recursive: true })
}
