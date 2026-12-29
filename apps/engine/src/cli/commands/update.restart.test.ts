import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// RER-1153: the update is accepted on an idle engine, and a message sent during the download started a
// run that the restart killed. The restart now waits for the engine to be at rest, for a bounded time.

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cli-update-restart-'))
process.env.RERUN_API_KEY = ''

const state = vi.hoisted(() => ({
    calls: [] as string[],
    health: [] as Array<Record<string, number> | 'down' | 'slow'>,
    healthReads: 0,
}))

vi.mock('../../config/env.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../config/env.js')>()), desktopEnabled: () => false }))

vi.mock('../../runtime/layout.js', async importOriginal => {
    const { resolve: resolvePath } = await import('node:path')
    const root = resolvePath(import.meta.dirname, '../../../../..')
    return { ...(await importOriginal<typeof import('../../runtime/layout.js')>()), detectLayout: () => ({ kind: 'monorepo', root, packageDir: resolvePath(root, 'apps', 'engine') }) }
})

vi.mock('node:child_process', () => ({
    execFileSync: (command: string, args: string[], options?: { encoding?: string }) => {
        state.calls.push(`${command} ${args.join(' ')}`)
        return options?.encoding ? '' : Buffer.from('')
    },
    spawn: () => ({ unref: () => {} }),
}))

vi.mock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    const existsSync = (path: string) => (path === '/proc/sys/vm/drop_caches' ? false : real.existsSync(path))
    return { ...real, existsSync, default: { ...real, existsSync } }
})

vi.mock('../../datadir/ladder.js', () => ({ prepareDataDir: async () => {} }))

const { updateCommand } = await import('./update.js')

const IDLE = { activeRuns: 0, backgroundCommands: 0, desktopViewers: 0 }
const BUSY = { activeRuns: 1, backgroundCommands: 0, desktopViewers: 0 }
const RESTART = 'sudo systemctl restart rerun'

let out = ''

beforeEach(() => {
    state.calls = []
    state.health = []
    state.healthReads = 0
    out = ''
    vi.spyOn(process, 'getuid').mockReturnValue(1000)
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
        out += String(chunk)
        return true
    })
    vi.stubEnv('RERUN_SERVICE', undefined)
    vi.stubGlobal('fetch', async (url: string) => {
        if (!String(url).endsWith('/health')) throw new Error(`unexpected fetch ${url}`)
        const answer = state.health[Math.min(state.healthReads, state.health.length - 1)] ?? 'down'
        state.healthReads += 1
        if (answer === 'down') throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3000'), { code: 'ECONNREFUSED' }) })
        if (answer === 'slow') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
        return new Response(JSON.stringify(answer), { status: 200 })
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('restarting once the engine is at rest', () => {
    it('holds the restart while a run started during the update is in flight', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
        state.health = [BUSY, BUSY, IDLE]
        const update = updateCommand([])
        await vi.advanceTimersByTimeAsync(1)
        expect(state.calls).not.toContain(RESTART)
        expect(out).toContain('waiting for the engine to be at rest before restarting (1 run(s), 0 background command(s), 0 screen viewer(s), 0 call(s))')
        await vi.advanceTimersByTimeAsync(5_000)
        expect(state.calls).not.toContain(RESTART)
        await vi.advanceTimersByTimeAsync(5_000)
        await update
        expect(state.healthReads).toBe(3)
        expect(state.calls.at(-1)).toBe(RESTART)
    })

    it('waits for a command left running and a screen being watched', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
        state.health = [{ ...IDLE, backgroundCommands: 1 }, { ...IDLE, desktopViewers: 1 }, IDLE]
        const update = updateCommand([])
        await vi.advanceTimersByTimeAsync(10_000)
        await update
        expect(state.healthReads).toBe(3)
        expect(state.calls.at(-1)).toBe(RESTART)
    })

    it('restarts anyway after ten minutes of an engine that never rests', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
        state.health = [BUSY]
        const update = updateCommand([])
        await vi.advanceTimersByTimeAsync(9 * 60_000)
        expect(state.calls).not.toContain(RESTART)
        await vi.advanceTimersByTimeAsync(60_000)
        await update
        expect(out).toContain('engine still busy after 10 min: restarting')
        expect(state.calls.at(-1)).toBe(RESTART)
    })

    it('restarts at once when the engine refuses the connection', async () => {
        state.health = ['down']
        await updateCommand([])
        expect(state.healthReads).toBe(1)
        expect(state.calls.at(-1)).toBe(RESTART)
    })

    it('reads again an engine slow to answer instead of restarting under its run', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
        state.health = ['slow', IDLE]
        const update = updateCommand([])
        await vi.advanceTimersByTimeAsync(1)
        expect(state.calls).not.toContain(RESTART)
        expect(out).toContain('engine slow to answer /health')
        await vi.advanceTimersByTimeAsync(5_000)
        await update
        expect(state.healthReads).toBe(2)
        expect(state.calls.at(-1)).toBe(RESTART)
    })

    it('reads nothing with --no-restart', async () => {
        state.health = [BUSY]
        await updateCommand(['--no-restart'])
        expect(state.healthReads).toBe(0)
        expect(state.calls).not.toContain(RESTART)
    })

    it('restarts at once with --force, as the hub asks for a busy box', async () => {
        state.health = [BUSY]
        await updateCommand(['--force'])
        expect(state.healthReads).toBe(0)
        expect(state.calls.at(-1)).toBe(RESTART)
    })
})
