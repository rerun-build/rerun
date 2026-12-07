import { existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'

// Frozen: data-dir step 10, see `steps/io.ts`.
export async function boxBrand(io: StepIo): Promise<void> {
    const target = resolve(io.dataDir, 'brand.json')
    if (existsSync(target)) return
    const tmp = `${target}.tmp`
    await writeFile(tmp, `${JSON.stringify({ name: 'Rerun', whiteLabel: false, supportEmail: null }, null, 4)}\n`, 'utf8')
    await rename(tmp, target)
}
