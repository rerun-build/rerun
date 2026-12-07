import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LeftCommand } from './background-commands.js'
import type { ProcSource } from './monitor.js'

const sent = vi.hoisted(() => [] as Record<string, unknown>[])
const answers = vi.hoisted(() => [] as { delivered: boolean; reason?: string }[])
vi.mock('../notify.js', () => ({ sendNotification: async (input: Record<string, unknown>) => (sent.push(input), answers.shift() ?? { delivered: true }) }))

const { rememberLeftCommands, stoppedMessage, takeStoppedCommands, tellAboutStoppedCommands } = await import('./stopped-commands.js')

const BOOT_SECONDS = 1_796_000_000
const NOW = new Date((BOOT_SECONDS + 5 * 3600) * 1000)
const CRAWL: LeftCommand = { pid: 700, agentId: 'agent-1', sessionId: 'session-1', startedAt: new Date((BOOT_SECONDS + 60) * 1000).toISOString(), command: 'python3 scrape/full_crawl.py' }
const stat = (pid: number, startSecondsAfterBoot: number) => `${pid} (python3) S 1 ${pid} ${pid} 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 ${startSecondsAfterBoot * 100} 1000 100`

function machine(files: Record<string, string> = {}): ProcSource {
    return { read: path => ({ '/proc/stat': `btime ${BOOT_SECONDS}\n`, ...files })[path] ?? null, pids: () => [], statfs: () => null }
}

const noWait = async () => {}

let path: string
beforeEach(() => {
    path = join(mkdtempSync(join(tmpdir(), 'rerun-stopped-')), 'background-commands.json')
    sent.length = 0
    answers.length = 0
})

describe('rememberLeftCommands', () => {
    it('keeps the list on disk and drops the file once nothing is left running', () => {
        rememberLeftCommands([CRAWL], NOW, path)
        expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ writtenAt: NOW.toISOString(), commands: [CRAWL] })
        rememberLeftCommands([], NOW, path)
        expect(existsSync(path)).toBe(false)
    })
})

describe('takeStoppedCommands', () => {
    it('returns what the previous engine left running and is gone, then forgets it', () => {
        rememberLeftCommands([CRAWL], NOW, path)
        expect(takeStoppedCommands(machine(), NOW, path)).toEqual([CRAWL])
        expect(existsSync(path)).toBe(false)
    })

    it('leaves out a command still running, but not a new process that took its pid', () => {
        writeFileSync(path, JSON.stringify({ writtenAt: NOW.toISOString(), commands: [CRAWL] }))
        expect(takeStoppedCommands(machine({ '/proc/700/stat': stat(700, 60) }), NOW, path)).toEqual([])
        writeFileSync(path, JSON.stringify({ writtenAt: NOW.toISOString(), commands: [CRAWL] }))
        expect(takeStoppedCommands(machine({ '/proc/700/stat': stat(700, 4000) }), NOW, path)).toEqual([CRAWL])
    })

    it('ignores a list older than a day, which comes from a restored backup, and a broken file', () => {
        writeFileSync(path, JSON.stringify({ writtenAt: new Date(NOW.getTime() - 25 * 3600_000).toISOString(), commands: [CRAWL] }))
        expect(takeStoppedCommands(machine(), NOW, path)).toEqual([])
        writeFileSync(path, '{oops')
        expect(takeStoppedCommands(machine(), NOW, path)).toEqual([])
        expect(takeStoppedCommands(machine(), NOW, path)).toEqual([])
    })
})

describe('tellAboutStoppedCommands', () => {
    it('sends one notification to each conversation that started a lost command', async () => {
        const other = { ...CRAWL, pid: 701, command: 'node bot.js' }
        await tellAboutStoppedCommands([CRAWL, other, { ...CRAWL, pid: 800, sessionId: 'session-2' }, { ...CRAWL, pid: 900, agentId: 'agent-2', sessionId: null }], NOW, noWait)
        expect(sent).toHaveLength(3)
        expect(sent[0]).toMatchObject({ event: 'agent.notification', kind: 'info', agentId: 'agent-1', sessionId: 'session-1', runId: null, title: 'Background command stopped' })
        expect(sent[0]!.message).toContain('stopped 2 commands')
        expect(sent[1]).toMatchObject({ agentId: 'agent-1', sessionId: 'session-2' })
        expect(sent[2]).toMatchObject({ agentId: 'agent-2', sessionId: null })
    })

    it('tries again while the hub does not take it, three times at most', async () => {
        const waits: number[] = []
        const wait = async (ms: number) => void waits.push(ms)
        answers.push({ delivered: false, reason: 'status 502' }, { delivered: false, reason: 'status 502' })
        await tellAboutStoppedCommands([CRAWL], NOW, wait)
        expect(sent).toHaveLength(3)
        expect(waits).toEqual([60_000, 60_000])

        sent.length = 0
        answers.push(...Array(5).fill({ delivered: false, reason: 'status 502' }))
        await tellAboutStoppedCommands([CRAWL], NOW, wait)
        expect(sent).toHaveLength(3)
    })

    it('does not try again without a hub to tell', async () => {
        answers.push({ delivered: false, reason: 'webhook not configured' })
        await tellAboutStoppedCommands([CRAWL], NOW, noWait)
        expect(sent).toHaveLength(1)
    })

    it('says which command stopped and how long it had run', () => {
        expect(stoppedMessage([CRAWL], NOW)).toBe('The machine restarted at ' + NOW.toISOString().slice(11, 16) + ' UTC and stopped a command this coworker had left running: `python3 scrape/full_crawl.py` (started about 5 h earlier). Ask it to start again what had not finished.')
    })
})
