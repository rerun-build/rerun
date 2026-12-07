import { existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chmodRegular } from './files.js'
import type { StepIo } from './io.js'

// Frozen: data-dir step 8, see `steps/io.ts`.
export async function remoteComputers(io: StepIo): Promise<void> {
    const dir = resolve(io.dataDir, 'remote')
    const target = resolve(dir, 'computers.json')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await chmodRegular(dir, 0o700, 'dir')
    if (existsSync(target)) return
    const tmp = `${target}.tmp`
    await writeFile(tmp, `${JSON.stringify({ computers: [] }, null, 4)}\n`, { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, target)
}
