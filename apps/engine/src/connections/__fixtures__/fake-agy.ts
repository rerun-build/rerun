import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

export type FakeAcpSettings = {
    models?: string[]
    currentModel?: string
    tier?: { id: string; name: string }
    turn?: Array<Record<string, unknown>>
    stopReason?: string
    usage?: Record<string, number>
    goneSessions?: string[]
    refusedModels?: string[]
    authRequired?: boolean
    newSessionError?: { code: number; message: string; data?: unknown }
    promptError?: { code: number; message: string; data?: unknown }
}

export type FakeAgySettings = { email?: string; refreshToken?: string; noLink?: boolean; usage?: string; usageExit?: number; acp?: FakeAcpSettings }

// The fake CLI, written as an executable with this Node as its interpreter: the engine starts `agy`
// with a PATH of its own, where `env node` may find nothing.
export type FakeAgy = { path: string; set: (next: FakeAgySettings) => void; received: () => Array<Record<string, unknown>>; clearLog: () => void }

export function writeFakeAgy(dir: string, settings: FakeAgySettings = {}): FakeAgy {
    const path = resolve(dir, 'agy')
    writeFileSync(path, `#!${process.execPath}\n${readFileSync(new URL('./fake-agy.mjs', import.meta.url), 'utf8')}`)
    chmodSync(path, 0o755)
    const set = (next: FakeAgySettings) => writeFileSync(`${path}.json`, JSON.stringify(next))
    set(settings)
    const received = () => (existsSync(`${path}.log`) ? readFileSync(`${path}.log`, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>) : [])
    const clearLog = () => rmSync(`${path}.log`, { force: true })
    return { path, set, received, clearLog }
}
