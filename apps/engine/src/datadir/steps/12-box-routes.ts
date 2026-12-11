import { existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { StepIo } from './io.js'

// Frozen: data-dir step 12, see `steps/io.ts`.
export async function boxRoutes(io: StepIo): Promise<void> {
    const dir = resolve(io.dataDir, 'connections')
    const target = resolve(dir, 'routes.json')
    if (existsSync(target)) return
    await mkdir(dir, { recursive: true })
    const tmp = `${target}.tmp`
    await writeFile(tmp, `${JSON.stringify({ enabled: false, routes: [] }, null, 4)}\n`, 'utf8')
    await rename(tmp, target)
}
