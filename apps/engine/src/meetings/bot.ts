import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { env } from '../config/env.js'
import { meetScreensDir, meetToolsDir } from '../config/paths.js'
import { canSudo, hasCommand, isRoot } from '../cli/commands/exec.js'
import { childProcessEnv } from '../lib/child-env.js'
import { logger } from '../lib/logger.js'
import { removeOtherVersions } from '../lib/tool-versions.js'
import { HUB_ROUTES, hubBaseUrl, hubLinked } from '../runtime/hub-fetch.js'
import { INTERACTIVE_ENV } from '../runtime/resources/cgroups.js'
import { displayEnv, holdDisplay } from '../tools/virtual-display.js'
import { meetBotEventSchema, type MeetBotEvent } from './events.js'

// The bot that sits in a call for a coworker is rerun-meet (github.com/rerun-build/rerun-meet), a fork of
// Vexa's meeting bot: one process per call, on a screen of its own, that writes what happens in the call
// on its stdout and takes what to write in the call chat on its stdin. The engine installs it the first
// time a coworker is sent into a call, at the version pinned here, with the Chromium it runs on.
export const MEET_VERSION = '0.2.0'
const MEET_PACKAGE = 'rerun-meet'

// A developer's checkout or a test's fake bot, run instead of the pinned install.
const configuredBot = (): string | null => process.env.RERUN_MEET_PATH || null

// A call needs an X screen the bot moves its mouse on: a Linux machine, or a bot of a developer's own.
export const meetingsRunHere = (): boolean => process.platform === 'linux' || configuredBot() !== null

const INSTALL_TIMEOUT_MS = 15 * 60_000
// What it takes to leave a call cleanly: the Leave button, then the last words transcribed.
const LEAVE_GRACE_MS = 30_000

const run = promisify(execFile)

let installing: Promise<string> | null = null

const installedEntry = (dir: string) => resolve(dir, 'node_modules', MEET_PACKAGE, 'dist', 'cli.js')
const browsersDir = (dir: string) => resolve(dir, 'browsers')
const isInstalled = (dir: string): boolean => existsSync(installedEntry(dir)) && existsSync(browsersDir(dir))

// The bot's entry point, installed first when it is not yet. Concurrent calls share one install.
function ensureMeetInstalled(): Promise<string> {
    const configured = configuredBot()
    if (configured) return Promise.resolve(configured)
    const dir = meetToolsDir(MEET_VERSION)
    if (isInstalled(dir)) return Promise.resolve(installedEntry(dir))
    installing ??= install(dir).finally(() => (installing = null))
    return installing
}

// What the boot does, so that no call waits for a new pin to download: a machine that has a bot moves to
// the pin, one that never sat in a call stays without it.
export async function updateInstalledMeet(): Promise<'absent' | 'current' | 'updated'> {
    const dir = meetToolsDir(MEET_VERSION)
    if (configuredBot() || isInstalled(dir)) return 'current'
    const versions = (await readdir(dirname(dir)).catch(() => [])).filter(entry => !entry.includes('.staging-'))
    if (versions.length === 0) return 'absent'
    await ensureMeetInstalled()
    return 'updated'
}

async function install(dir: string): Promise<string> {
    const staging = `${dir}.staging-${process.pid}`
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging, { recursive: true })
    const quiet = { env: childProcessEnv({}, { PLAYWRIGHT_BROWSERS_PATH: browsersDir(staging) }), timeout: INSTALL_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }
    logger.info({ version: MEET_VERSION }, 'installing the meeting bot')
    try {
        await run('npm', ['install', '--prefix', staging, '--no-audit', '--no-fund', '--loglevel=error', `${MEET_PACKAGE}@${MEET_VERSION}`], quiet)
        await run(process.execPath, [resolve(staging, 'node_modules', 'playwright', 'cli.js'), 'install', 'chromium'], quiet)
        await installClipboard()
        await rm(dir, { recursive: true, force: true })
        await rename(staging, dir)
    } catch (error) {
        await rm(staging, { recursive: true, force: true })
        throw error
    }
    await removeOtherVersions(dir).catch(err => logger.warn({ err }, 'an older meeting bot not removed'))
    return installedEntry(dir)
}

// The bot pastes what it writes in the call chat through the X clipboard. Best effort: without it the
// bot types the text instead.
async function installClipboard(): Promise<void> {
    if (hasCommand('xclip') || process.platform !== 'linux') return
    if (!isRoot() && !canSudo()) return
    const sudo = isRoot() ? [] : ['sudo', '-n']
    const [command, ...args] = [...sudo, 'apt-get', 'install', '-y', '--no-install-recommends', 'xclip']
    await run(command!, args, { timeout: 5 * 60_000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } }).catch(err => logger.warn({ err }, 'xclip not installed for the meeting bot'))
}

type MeetBotAct = { action: 'chat_send'; text: string } | { action: 'leave' }

export type MeetBotHandle = { send(act: MeetBotAct): void; leave(): void }

type LiveBot = { child: ChildProcess; release: () => void; leaveTimer: NodeJS.Timeout | null }

const bots = new Map<string, LiveBot>()

// The calls the machine sits in right now, all its coworkers together.
export const meetBotsRunning = (): number => bots.size

type MeetBotStart = {
    botId: string
    meetingId: string
    // The coworker in the call: the hub bills what it hears to it.
    agentId: string
    url: string
    name: string
    onEvent: (event: MeetBotEvent) => void
    // Once, whatever ended the process.
    onExit: (stderrTail: string) => void
}

const transcribeUrl = (agentId: string): string | null => (hubLinked() ? `${hubBaseUrl()}${HUB_ROUTES.meetingTranscription}?agent=${encodeURIComponent(agentId)}` : null)

export async function startMeetBot(start: MeetBotStart): Promise<MeetBotHandle> {
    const entry = await ensureMeetInstalled()
    const display = await holdDisplay(`meet-${start.botId}`)
    const transcribe = transcribeUrl(start.agentId)
    const args = ['--url', start.url, '--name', start.name, '--max-minutes', '120', '--alone-seconds', '300', '--lobby-minutes', '15', ...(transcribe ? ['--transcribe-url', transcribe] : [])]
    const [command, ...prefix] = /\.(c|m)?js$/.test(entry) ? [process.execPath, entry] : [entry]
    const child = spawn(command!, [...prefix, ...args], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: childProcessEnv({}, {
            ...(display.display ? displayEnv(display.display) : {}),
            ...INTERACTIVE_ENV,
            PLAYWRIGHT_BROWSERS_PATH: browsersDir(meetToolsDir(MEET_VERSION)),
            RERUN_MEET_SCREENSHOTS: meetScreensDir(start.meetingId),
            ...(transcribe ? { RERUN_MEET_TRANSCRIBE_KEY: env().RERUN_API_KEY ?? '' } : {}),
        }),
    })
    // A bot that just died refuses what is written to it: an EPIPE with no listener would end the engine.
    child.stdin?.on('error', err => logger.warn({ err, meetingId: start.meetingId }, 'the meeting bot stopped reading'))
    const bot: LiveBot = { child, release: display.release, leaveTimer: null }
    bots.set(start.botId, bot)

    let stderr = ''
    child.stderr?.on('data', chunk => (stderr = (stderr + String(chunk)).slice(-4000)))
    createInterface({ input: child.stdout! }).on('line', line => {
        const parsed = (() => {
            try {
                return meetBotEventSchema.safeParse(JSON.parse(line))
            } catch {
                return null
            }
        })()
        if (parsed?.success) start.onEvent(parsed.data)
    })
    let exited = false
    const exit = () => {
        if (exited) return
        exited = true
        if (bot.leaveTimer) clearTimeout(bot.leaveTimer)
        bots.delete(start.botId)
        bot.release()
        void rm(meetScreensDir(start.meetingId), { recursive: true, force: true }).catch(err => logger.warn({ err, meetingId: start.meetingId }, 'meeting bot screenshots not removed'))
        start.onExit(stderr)
    }
    child.on('error', err => {
        logger.warn({ err, meetingId: start.meetingId }, 'the meeting bot did not start')
        exit()
    })
    child.on('close', exit)

    const write = (act: MeetBotAct) => {
        if (child.stdin?.writable) child.stdin.write(`${JSON.stringify(act)}\n`)
    }
    return {
        send: write,
        leave: () => {
            write({ action: 'leave' })
            bot.leaveTimer ??= setTimeout(() => child.kill('SIGTERM'), LEAVE_GRACE_MS)
            bot.leaveTimer.unref()
        },
    }
}

// The engine stops: every bot leaves its call, then is ended.
export async function stopAllMeetBots(): Promise<void> {
    const leaving = [...bots.values()].map(
        bot =>
            new Promise<void>(done => {
                bot.child.once('close', () => done())
                bot.child.stdin?.end()
                setTimeout(() => {
                    bot.child.kill('SIGKILL')
                    done()
                }, 10_000).unref()
            }),
    )
    await Promise.all(leaving)
}
