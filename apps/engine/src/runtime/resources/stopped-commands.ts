import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sleep } from '@rerun/contracts'
import { z } from 'zod'
import { productText } from '../../brand/brand.js'
import { dataDir } from '../../config/paths.js'
import { logger } from '../../lib/logger.js'
import { withRetry } from '../../lib/retry.js'
import { sendNotification, type NotificationInput } from '../notify.js'
import { bootTimeMs, parseProcStat, startedAtIso, type LeftCommand } from './background-commands.js'
import { procSource, type ProcSource } from './monitor.js'

// A reboot kills the commands a coworker left running, and so does a restart of the engine for those it
// could not move beside itself, so their list has to be on disk before: the next boot reads it and tells
// the workspace what was lost. Rewritten when it changes and at least hourly, so a list older than a day
// at boot comes from a backup restored onto another machine, not from this one. Optional: no file is
// nothing to say.
const STATE_FILE = 'background-commands.json'
const STATE_REFRESH_MS = 60 * 60 * 1000
const STATE_MAX_AGE_MS = 24 * 60 * 60 * 1000

const stateFileSchema = z.object({
    writtenAt: z.string(),
    commands: z.array(z.object({ pid: z.number(), startedAt: z.string(), agentId: z.string(), sessionId: z.string().nullable(), command: z.string() })),
})

const statePath = (): string => join(dataDir(), STATE_FILE)

let written: string | null = null
let writtenAtMs = 0

export function rememberLeftCommands(commands: LeftCommand[], now: Date = new Date(), path: string = statePath()): void {
    const key = JSON.stringify(commands)
    if (commands.length === 0) {
        if (written !== key) rmSync(path, { force: true })
        written = key
        return
    }
    if (key === written && now.getTime() - writtenAtMs < STATE_REFRESH_MS) return
    const temporary = `${path}.tmp`
    writeFileSync(temporary, JSON.stringify({ writtenAt: now.toISOString(), commands }))
    renameSync(temporary, path)
    written = key
    writtenAtMs = now.getTime()
}

function stillRunning(command: LeftCommand, read: ProcSource['read'], boot: number | null): boolean {
    const stat = parseProcStat(read(`/proc/${command.pid}/stat`))
    return boot !== null && stat !== null && startedAtIso(boot, stat.startTicks) === command.startedAt
}

function readState(path: string): z.infer<typeof stateFileSchema> | null {
    try {
        const parsed = stateFileSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')))
        return parsed.success ? parsed.data : null
    } catch {
        return null
    }
}

// The commands the previous engine left running that are gone now. Read once at boot, before the watch
// writes the list of this engine over it.
export function takeStoppedCommands(source: ProcSource = procSource, now: Date = new Date(), path: string = statePath()): LeftCommand[] {
    const state = readState(path)
    rmSync(path, { force: true })
    if (!state || now.getTime() - Date.parse(state.writtenAt) > STATE_MAX_AGE_MS) return []
    const boot = bootTimeMs(source.read)
    return state.commands.filter(command => !stillRunning(command, source.read, boot))
}

export function stoppedMessage(commands: LeftCommand[], now: Date): string {
    const hours = (command: LeftCommand) => Math.max(1, Math.round((now.getTime() - Date.parse(command.startedAt)) / 3_600_000))
    const listed = commands.map(command => `\`${command.command}\` (started about ${hours(command)} h earlier)`).join(', ')
    const what = commands.length === 1 ? 'a command' : `${commands.length} commands`
    return `The machine restarted at ${now.toISOString().slice(11, 16)} UTC and stopped ${what} this coworker had left running: ${listed}. Ask it to start again what had not finished.`
}

// The hub may still be starting when the machine comes back: the notice is sent again a few times.
const DELIVERY_RETRY_DELAYS_MS = [60_000, 60_000]

async function deliver(notification: NotificationInput, wait: (ms: number) => Promise<void>): Promise<boolean> {
    const { delivered } = await withRetry(() => sendNotification(notification), {
        delaysMs: DELIVERY_RETRY_DELAYS_MS,
        retryWhen: ({ delivered, reason }) => !delivered && reason !== 'webhook not configured',
        retryOnError: () => false,
        wait,
    })
    return delivered
}

// One notification per conversation that started a lost command, which the hub sends to the people
// of that conversation, as a heads-up of the coworker. A message in the chat itself would open a turn
// on a message of its own, which not every provider reads back: the coworker learns it when someone
// asks it to start the command again.
export async function tellAboutStoppedCommands(commands: LeftCommand[], now: Date = new Date(), wait: (ms: number) => Promise<void> = sleep): Promise<void> {
    const byConversation = new Map<string, LeftCommand[]>()
    for (const command of commands) {
        const key = `${command.agentId}\0${command.sessionId ?? ''}`
        byConversation.set(key, [...(byConversation.get(key) ?? []), command])
    }
    for (const lost of byConversation.values()) {
        const { agentId, sessionId } = lost[0]!
        logger.warn({ agent: agentId, session: sessionId, commands: lost.map(command => command.command) }, 'restart stopped commands a coworker left running')
        const delivered = await deliver({ event: 'agent.notification', kind: 'info', agentId, sessionId, runId: null, message: productText(stoppedMessage(lost, now)), title: 'Background command stopped' }, wait)
        if (!delivered) logger.warn({ agent: agentId, session: sessionId }, 'stopped commands notice not delivered')
    }
}
