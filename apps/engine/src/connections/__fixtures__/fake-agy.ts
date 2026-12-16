import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

export type FakeAgySettings = { email?: string; refreshToken?: string; noLink?: boolean; usage?: string; usageExit?: number }

// The fake CLI, written as an executable with this Node as its interpreter: the engine starts `agy`
// with a PATH of its own, where `env node` may find nothing.
export function writeFakeAgy(dir: string, settings: FakeAgySettings = {}): { path: string; set: (next: FakeAgySettings) => void } {
    const path = resolve(dir, 'agy')
    writeFileSync(path, `#!${process.execPath}\n${readFileSync(new URL('./fake-agy.mjs', import.meta.url), 'utf8')}`)
    chmodSync(path, 0o755)
    const set = (next: FakeAgySettings) => writeFileSync(`${path}.json`, JSON.stringify(next))
    set(settings)
    return { path, set }
}
