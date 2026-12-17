import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// What `kimi acp` plays: the steps of a turn (an update, `{ waitMs }`, `{ callTool }`), the end of a turn,
// and the refusals measured on a real account.
export type FakeKimiAcp = {
    turn?: Array<Record<string, unknown>>
    stopReason?: string
    usage?: Record<string, number>
    goneSessions?: string[]
    refusedModels?: string[]
    noPlan?: boolean
    // Any refusal of `session/prompt`, as Kimi Code passes on an answer of the API.
    promptError?: { code: number; message: string }
    // A refusal of `session/set_config_option`, where the CLI renews its sign-in before a model or a level.
    configError?: { code: number; message: string }
    signedOut?: boolean
    mode?: string
    // A turn that goes on past `session/cancel`, as a CLI stuck on a call would.
    ignoreCancel?: boolean
    // What `session/list` answers for the sessions of earlier processes.
    listedSessions?: Array<{ sessionId: string; updatedAt?: string }>
}

export type FakeKimiSettings = {
    acp?: FakeKimiAcp
    accountId?: string
    refreshToken?: string
    approved?: string[]
    denied?: string[]
    expiresInSec?: number
    noLink?: boolean
    loginExit?: number
}

// The fake CLI, written as an executable with this Node as its interpreter: the engine starts `kimi`
// with a PATH of its own, where `env node` may find nothing.
export type FakeKimi = {
    path: string
    set: (next: FakeKimiSettings) => void
    // Approves (or denies) a user code on kimi.ai, as the person would: the waiting `kimi login` sees it.
    approve: (userCode: string, account?: Pick<FakeKimiSettings, 'accountId' | 'refreshToken'>) => void
    deny: (userCode: string) => void
    received: () => Array<Record<string, unknown>>
    clearLog: () => void
}

export function writeFakeKimi(dir: string, settings: FakeKimiSettings = {}): FakeKimi {
    const path = resolve(dir, 'kimi')
    writeFileSync(path, `#!${process.execPath}\n${readFileSync(new URL('./fake-kimi.mjs', import.meta.url), 'utf8')}`)
    chmodSync(path, 0o755)
    let current: FakeKimiSettings = {}
    const set = (next: FakeKimiSettings) => {
        current = next
        // Whole or not at all: a waiting `kimi login` reads it every few milliseconds.
        writeFileSync(`${path}.json.tmp`, JSON.stringify(next))
        renameSync(`${path}.json.tmp`, `${path}.json`)
    }
    set(settings)
    const approve: FakeKimi['approve'] = (userCode, account = {}) => set({ ...current, ...account, approved: [...(current.approved ?? []), userCode] })
    const deny: FakeKimi['deny'] = userCode => set({ ...current, denied: [...(current.denied ?? []), userCode] })
    const received = () => (existsSync(`${path}.log`) ? readFileSync(`${path}.log`, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>) : [])
    const clearLog = () => rmSync(`${path}.log`, { force: true })
    return { path, set, approve, deny, received, clearLog }
}
