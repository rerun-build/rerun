import { existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'

// Frozen: data-dir step 2, see `steps/io.ts`.
export async function boxPlan(io: StepIo): Promise<void> {
    const target = resolve(io.dataDir, 'plan.json')
    if (existsSync(target)) return
    const tmp = `${target}.tmp`
    await writeFile(tmp, `${JSON.stringify({ premiumModels: true }, null, 4)}\n`, 'utf8')
    await rename(tmp, target)
}
