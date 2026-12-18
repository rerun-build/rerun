import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteCapability } from '@rerun/contracts'
import { ComputerWorker } from '../src/worker/computer-worker'
import { ComputerFiles } from '../src/worker/files'

// Windows answers EPERM to creating a drive root (`E:\`), even though it exists, and a recursive mkdir
// passes that EPERM on. Here the root is a temporary folder whose creation fails the same way.
const driveRoot = vi.hoisted(() => ({ path: '' }))

vi.mock('node:fs/promises', async importOriginal => {
    const actual = await importOriginal<typeof import('node:fs/promises')>()
    return {
        ...actual,
        mkdir: async (path: Parameters<typeof actual.mkdir>[0], options?: Parameters<typeof actual.mkdir>[1]) => {
            if (driveRoot.path && path === driveRoot.path) throw Object.assign(new Error(`EPERM: operation not permitted, mkdir '${path}'`), { code: 'EPERM', syscall: 'mkdir', path })
            return actual.mkdir(path, options)
        },
    }
})

const link = { computerId: 'c1', hubOrigin: 'http://hub', token: 't' }
const capabilities: RemoteCapability[] = ['shell', 'files', 'jobs']
const workers: ComputerWorker[] = []

function workerOn(workDir: string) {
    const worker = new ComputerWorker({
        dataDir: mkdtempSync(join(tmpdir(), 'rerun-drive-root-data-')),
        appVersion: '1.0.0',
        settings: { paused: false, workDir, capabilities },
        send: () => {},
        env: Promise.resolve({ ...process.env, SHELL: process.env.SHELL ?? '/bin/sh' }),
    })
    workers.push(worker)
    return worker
}

const run = (worker: ComputerWorker, command: string, cwd?: string) => worker.handle({ type: 'req', id: '1', method: 'exec.run', params: { execId: `e${Math.random()}`, command, cwd, timeoutMs: 30_000 } }, link) as Promise<{ exitCode: number | null; stdout: string }>
const startJob = (worker: ComputerWorker, command: string) => worker.handle({ type: 'req', id: '2', method: 'job.start', params: { command } }, link) as Promise<{ job: { state: string; cwd: string } }>

function simulatedDrive() {
    driveRoot.path = realpathSync.native(mkdtempSync(join(tmpdir(), 'rerun-drive-')))
    return driveRoot.path
}

afterEach(() => {
    for (const worker of workers.splice(0)) worker.shutdown()
    driveRoot.path = ''
})

describe('a drive root as the working folder of a linked computer', () => {
    it('runs a command there', async () => {
        const drive = simulatedDrive()
        const result = await run(workerOn(drive), 'echo ok')
        expect(result).toMatchObject({ exitCode: 0 })
        expect(result.stdout.trim()).toBe('ok')
    })

    it('runs a command in a folder of the drive', async () => {
        const drive = simulatedDrive()
        mkdirSync(join(drive, 'website'))
        expect(await run(workerOn(drive), 'echo ok', join(drive, 'website'))).toMatchObject({ exitCode: 0 })
    })

    it('starts a background job there', async () => {
        const drive = simulatedDrive()
        expect((await startJob(workerOn(drive), 'echo ok')).job).toMatchObject({ state: 'running', cwd: drive })
    })

    it('writes and receives a file right at the root', async () => {
        const drive = simulatedDrive()
        const files = new ComputerFiles(process.platform === 'win32' ? 'win' : 'linux', () => drive, drive)
        const scope = { roots: [drive], sensitiveOk: false }
        await files.write(join(drive, 'notes.txt'), 'hello', 'utf8', scope)
        expect(readFileSync(join(drive, 'notes.txt'), 'utf8')).toBe('hello')
        const data = Buffer.from('pushed')
        await files.push({ path: join(drive, 'pushed.txt'), offset: 0, data: data.toString('base64'), final: true, sha256: createHash('sha256').update(data).digest('hex'), overwrite: false }, scope)
        expect(readFileSync(join(drive, 'pushed.txt'), 'utf8')).toBe('pushed')
    })

    it('still creates a working folder that does not exist yet', async () => {
        const workDir = join(simulatedDrive(), 'Rerun')
        expect(await run(workerOn(workDir), 'echo ok')).toMatchObject({ exitCode: 0 })
        expect(existsSync(workDir)).toBe(true)
    })

    it.runIf(process.platform === 'win32')('works on the real root of the system drive', async () => {
        const root = parse(process.cwd()).root
        const worker = workerOn(root)
        expect(await run(worker, 'dir')).toMatchObject({ exitCode: 0 })
        expect((await startJob(worker, 'echo ok')).job).toMatchObject({ state: 'running', cwd: root })
    })
})
