import { mkdtempSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_TERMINALS, type RemoteEventFrame } from '@rerun/contracts'
import { Jobs } from '../src/worker/jobs'
import { shellFor } from '../src/worker/shell'
import { loadPty, Terminals } from '../src/worker/terminals'

const require = createRequire(realpathSync(createRequire(import.meta.url).resolve('@lydell/node-pty')))
const ptyFolder = dirname(dirname(require.resolve(`@lydell/node-pty-${process.platform}-${process.arch}`)))
const size = { cols: 80, rows: 24 }
const cwd = realpathSync(tmpdir())
const opened: Terminals[] = []

function terminalsIn(pty = loadPty(ptyFolder)) {
    const frames: RemoteEventFrame[] = []
    const env = async () => ({ ...process.env, SHELL: '/bin/sh', PS1: '$ ', LANG: '' })
    const shell = async () => shellFor(process.platform, { SHELL: '/bin/sh' })
    const jobs = new Jobs({ dir: mkdtempSync(join(tmpdir(), 'rerun-terminal-jobs-')), shell, env, platform: process.platform, onFinished: () => {}, onCountChange: () => {} })
    const terminals = new Terminals({ pty, env, shell, jobs, platform: process.platform, tell: (_computerId, frame) => frames.push(frame) })
    opened.push(terminals)
    const text = (termId: string) => frames.flatMap(frame => (frame.event === 'terminal.output' && frame.termId === termId ? [frame.data] : [])).join('')
    const exit = (termId: string) => frames.find(frame => frame.event === 'terminal.exited' && frame.termId === termId)
    return { terminals, jobs, frames, text, exit }
}

const within = (check: () => void) => vi.waitFor(check, { timeout: 10_000 })

afterEach(() => {
    for (const terminals of opened.splice(0)) terminals.stopAll('disconnected')
})

describe.runIf(process.platform !== 'win32')('the terminals of a linked computer', () => {
    it('runs what the person types in a real terminal, accents and size included, and says how it ended', async () => {
        const { terminals, text, exit } = terminalsIn()
        expect(await terminals.start('c1', { termId: 't1', cwd, ...size })).toEqual({ title: 'sh' })
        expect(terminals.input('c1', 't1', 'test -t 0 && echo "tty-$((40+2)) été"; pwd\r')).toEqual({ written: true })
        await within(() => expect(text('t1')).toContain('tty-42 été'))
        expect(text('t1')).toContain(cwd)
        terminals.resize('c1', 't1', { cols: 101, rows: 33 })
        terminals.input('c1', 't1', 'stty size\r')
        await within(() => expect(text('t1')).toContain('33 101'))
        terminals.input('c1', 't1', 'exit 3\r')
        await within(() => expect(exit('t1')).toMatchObject({ exitCode: 3, reason: 'ended' }))
        expect(terminals.input('c1', 't1', 'echo late\r')).toEqual({ written: false })
    })

    it('stops a command with Ctrl+C and keeps the shell', async () => {
        const { terminals, text } = terminalsIn()
        await terminals.start('c1', { termId: 't1', cwd, ...size })
        terminals.input('c1', 't1', 'echo "ready-$((1+1))"; sleep 60\r')
        await within(() => expect(text('t1')).toContain('ready-2'))
        terminals.input('c1', 't1', '\x03')
        terminals.input('c1', 't1', 'echo back-$((1+1))\r')
        await within(() => expect(text('t1')).toContain('back-2'))
    })

    it('holds a command that prints without end until the other side has read', async () => {
        const { terminals, text } = terminalsIn()
        await terminals.start('c1', { termId: 't1', cwd, ...size })
        terminals.input('c1', 't1', 'yes\r')
        await within(() => expect(text('t1').length).toBeGreaterThanOrEqual(512 * 1024))
        await new Promise(resolve => setTimeout(resolve, 300))
        const held = text('t1').length
        await new Promise(resolve => setTimeout(resolve, 300))
        expect(text('t1').length).toBe(held)
        terminals.ack('c1', 't1', held)
        await within(() => expect(text('t1').length).toBeGreaterThan(held))
    })

    it('ends every shell when terminals are switched off, and says why', async () => {
        const { terminals, exit } = terminalsIn()
        await terminals.start('c1', { termId: 't1', cwd, ...size })
        terminals.stopAll('switched_off')
        await within(() => expect(exit('t1')).toMatchObject({ exitCode: null, reason: 'switched_off' }))
    })

    it('opens no shell for a link that dropped meanwhile', async () => {
        const { terminals, frames } = terminalsIn()
        const opening = terminals.start('c1', { termId: 't1', cwd, ...size })
        terminals.stopLink('c1')
        await expect(opening).rejects.toThrow(/closed before/)
        expect(frames).toEqual([])
    })

    it('keeps a terminal to the link that opened it, and refuses one too many', async () => {
        const { terminals, exit } = terminalsIn()
        await terminals.start('c1', { termId: 't0', cwd, ...size })
        expect(terminals.input('c2', 't0', 'echo no\r')).toEqual({ written: false })
        expect(terminals.close('c2', 't0')).toEqual({ closed: false })
        for (let i = 1; i < MAX_TERMINALS; i++) await terminals.start('c1', { termId: `t${i}`, cwd, ...size })
        await expect(terminals.start('c1', { termId: 'more', cwd, ...size })).rejects.toThrow(/already has/)
        expect(terminals.close('c1', 't0')).toEqual({ closed: true })
        await within(() => expect(exit('t0')).toMatchObject({ reason: 'ended' }))
    })

    it('follows a job from what it already printed to its end, and never types in it', async () => {
        const { terminals, jobs, text, exit } = terminalsIn()
        await jobs.start({ command: 'echo first; sleep 1; echo "then été"; exit 4', cwd, label: 'Migration' }, 'c1', 'job1')
        await within(async () => expect((await jobs.logs('c1', 'job1', 100)).output).toContain('first'))
        expect(await terminals.start('c1', { termId: 't1', cwd, jobId: 'job1', ...size })).toEqual({ title: 'Migration' })
        expect(text('t1')).toBe('first\n')
        expect(terminals.input('c1', 't1', 'echo no\r')).toEqual({ written: false })
        await within(() => expect(exit('t1')).toMatchObject({ exitCode: 4, reason: 'ended' }))
        expect(text('t1')).toBe('first\nthen été\n')
        await terminals.start('c1', { termId: 't2', cwd, jobId: 'job1', ...size })
        expect(text('t2')).toBe('first\nthen été\n')
        expect(exit('t2')).toMatchObject({ exitCode: 4 })
    })

    it('leaves the job running when its tab is closed', async () => {
        const { terminals, jobs } = terminalsIn()
        await jobs.start({ command: 'sleep 30', cwd }, 'c1', 'job1')
        await terminals.start('c1', { termId: 't1', cwd, jobId: 'job1', ...size })
        terminals.close('c1', 't1')
        expect(jobs.count()).toBe(1)
        await jobs.stopAll()
    })

    it('opens nothing where the app ships no terminal', async () => {
        const { terminals } = terminalsIn(loadPty(null))
        expect(terminals.available).toBe(false)
        await expect(terminals.start('c1', { termId: 't1', cwd, ...size })).rejects.toThrow(/cannot open a terminal/)
    })
})
