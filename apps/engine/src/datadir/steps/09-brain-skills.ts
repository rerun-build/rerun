import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'

// Frozen: data-dir step 9, see `steps/io.ts`.
export async function brainSkills(io: StepIo): Promise<void> {
    await mkdir(resolve(io.dataDir, 'brain-skills'), { recursive: true })
}
