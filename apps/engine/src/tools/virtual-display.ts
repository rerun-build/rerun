import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import type { Readable } from 'node:stream'
import { readAgentConfig } from '../agents/loader.js'
import { logger } from '../lib/logger.js'
import { INTERACTIVE_ENV } from '../runtime/resources/cgroups.js'

const X_SOCKETS_DIR = '/tmp/.X11-unix'
const XVFB_ARGS = ['-displayfd', '3', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp']
const START_TIMEOUT_MS = 5_000
const IDLE_STOP_MS = 60_000

type Xvfb = { display: string; child: ChildProcess }
type Slot = { xvfb: Promise<Xvfb | null>; display: string | null; pinned: boolean; uses: number; idleTimer: NodeJS.Timeout | null }

// `startedByEngine` is false on a screen someone else runs (the engine's DISPLAY, a session on :0),
// which the desktop shows as it is instead of dressing it.
export type DisplayHold = { display: string | null; startedByEngine: boolean; release: () => void }

const slots = new Map<string, Slot>()
const running = new Set<ChildProcess>()
// The cookie (`-auth`) of an X server someone else runs on a pinned display, without which it refuses every client.
const serverAuthorities = new Map<string, string>()
let exitHooked = false

const NOTHING_TO_RELEASE = () => {}

/**
 * A windowed Chromium passes bot checks that the headless one fails, so on a box without a screen
 * every agent gets an Xvfb of its own: what one agent has open never shows on another's screen. It
 * lives while something holds it and a minute past the last release. The display is null where none
 * can run (no Xvfb installed, or not Linux), and the browser falls back to headless.
 *
 * An agent pinned to a display (`pinnedDisplay`) always draws there, whatever the engine's DISPLAY:
 * on the X server already serving it (the machine's own screen on :0), never stopped by the
 * engine, or else on an Xvfb the engine starts on that very number, shared by every agent pinned
 * to it.
 */
export async function holdDisplay(agentId: string): Promise<DisplayHold> {
    const pinned = await pinnedDisplayOf(agentId)
    const key = pinned ? `display:${pinned}` : agentId
    if (pinned && !slots.has(key)) {
        // The number Xvfb handed another agent's own screen: sharing it would show that agent's
        // windows, and it stops once that agent lets it go.
        if (privateScreenOn(pinned)) {
            logger.warn({ agentId, display: pinned }, 'the pinned display is the screen of another coworker')
            return { display: null, startedByEngine: false, release: NOTHING_TO_RELEASE }
        }
        // The socket of an Xvfb we started is ours: its holds are counted, or it would stop under them.
        if (existsSync(`${X_SOCKETS_DIR}/X${pinned.slice(1)}`)) {
            rememberServerAuthority(pinned)
            return { display: pinned, startedByEngine: false, release: NOTHING_TO_RELEASE }
        }
    }
    if (!pinned && process.env.DISPLAY) return { display: process.env.DISPLAY, startedByEngine: false, release: NOTHING_TO_RELEASE }
    if (process.platform !== 'linux') return { display: null, startedByEngine: false, release: NOTHING_TO_RELEASE }
    const slot = slots.get(key) ?? openSlot(key, pinned)
    slot.uses++
    if (slot.idleTimer) clearTimeout(slot.idleTimer)
    slot.idleTimer = null
    const xvfb = await slot.xvfb
    if (pinned && !xvfb) logger.warn({ agentId, display: pinned }, 'the pinned display could not be started')
    let released = false
    return {
        display: xvfb?.display ?? null,
        startedByEngine: xvfb !== null,
        release: () => {
            if (released) return
            released = true
            slot.uses--
            if (slot.uses > 0 || slots.get(key) !== slot) return
            slot.idleTimer = setTimeout(() => xvfb?.child.kill(), IDLE_STOP_MS)
            slot.idleTimer.unref()
        },
    }
}

// What a process needs to draw on a display: its number, and the cookie its X server asks for when the engine did not start it.
export function displayEnv(display: string): Record<string, string> {
    const authority = serverAuthorities.get(display)
    return authority ? { DISPLAY: display, XAUTHORITY: authority } : { DISPLAY: display }
}

// Read again on every hold: the server may have come back with another cookie.
function rememberServerAuthority(display: string): void {
    const authority = serverAuthorityOf(display)
    if (authority) serverAuthorities.set(display, authority)
    else serverAuthorities.delete(display)
}

// The server's command line does not always carry the number (`Xorg vt2 -displayfd 3 -auth …` under GDM), so it is
// found by its lock or its socket. Its cookie is kept only when the engine may read it; one it cannot, like a display
// manager's own under root, leaves the screen to whatever access the engine already has (xhost).
function serverAuthorityOf(display: string): string | null {
    const pid = serverPidOf(display.slice(1))
    if (!pid) return null
    let argv: string[]
    try {
        argv = readFileSync(`/proc/${pid}/cmdline`).toString().split('\0')
    } catch {
        return null
    }
    const auth = argv.indexOf('-auth')
    const file = auth >= 0 ? argv[auth + 1] : undefined
    if (!file) return null
    try {
        accessSync(file, constants.R_OK)
        return file
    } catch {
        warnUnreadableAuthority(display, file)
        return null
    }
}

function serverPidOf(number: string): string | null {
    try {
        const pid = readFileSync(`/tmp/.X${number}-lock`, 'utf8').trim()
        if (/^\d+$/.test(pid)) return pid
    } catch {
        // A server started with -displayfd (GDM, SDDM) writes no lock.
    }
    return socketOwnerOf(`${X_SOCKETS_DIR}/X${number}`)
}

// The process holding the display's listening socket, among those the engine may look into.
function socketOwnerOf(path: string): string | null {
    try {
        const inodes = new Set(
            readFileSync('/proc/net/unix', 'utf8')
                .split('\n')
                .filter(line => line.endsWith(` ${path}`))
                .map(line => `socket:[${line.trim().split(/\s+/)[6]}]`),
        )
        if (inodes.size === 0) return null
        for (const pid of readdirSync('/proc').filter(entry => /^\d+$/.test(entry))) {
            let fds: string[]
            try {
                fds = readdirSync(`/proc/${pid}/fd`)
            } catch {
                continue
            }
            if (fds.some(fd => inodes.has(readLinkOrEmpty(`/proc/${pid}/fd/${fd}`)))) return pid
        }
    } catch {
        return null
    }
    return null
}

function readLinkOrEmpty(path: string): string {
    try {
        return readlinkSync(path)
    } catch {
        return ''
    }
}

const unreadableAuthoritiesWarned = new Set<string>()

// Once per cookie: with xhost the screen still opens, and every page the browser reads holds the display again.
function warnUnreadableAuthority(display: string, authority: string): void {
    const key = `${display} ${authority}`
    if (unreadableAuthoritiesWarned.has(key)) return
    unreadableAuthoritiesWarned.add(key)
    logger.warn({ display, authority }, 'the X server of the pinned display asks for a cookie the engine cannot read')
}

// An agent whose config cannot be read (the foreman before its first write, one being deleted)
// simply has no pin.
async function pinnedDisplayOf(agentId: string): Promise<string | null> {
    try {
        return (await readAgentConfig(agentId)).pinnedDisplay
    } catch {
        return null
    }
}

const privateScreenOn = (display: string): boolean => [...slots.values()].some(slot => !slot.pinned && slot.display === display)

function openSlot(key: string, display: string | null): Slot {
    if (display) serverAuthorities.delete(display)
    const slot: Slot = {
        uses: 0,
        idleTimer: null,
        display: null,
        pinned: display !== null,
        xvfb: startXvfb(display, () => {
            if (slot.idleTimer) clearTimeout(slot.idleTimer)
            if (slots.get(key) === slot) slots.delete(key)
        }),
    }
    void slot.xvfb.then(xvfb => (slot.display = xvfb?.display ?? null))
    slots.set(key, slot)
    return slot
}

function killRunningOnExit(): void {
    if (exitHooked) return
    exitHooked = true
    process.once('exit', () => running.forEach(child => child.kill()))
}

// With a display given, Xvfb serves that number and still writes it to the fd once it is ready.
function startXvfb(display: string | null, onGone: () => void): Promise<Xvfb | null> {
    return new Promise(resolve => {
        const child = spawn('Xvfb', display ? [display, ...XVFB_ARGS] : XVFB_ARGS, { stdio: ['ignore', 'ignore', 'ignore', 'pipe'], env: { ...process.env, ...INTERACTIVE_ENV } })
        const displayFd = child.stdio[3] as Readable
        const timer = setTimeout(() => child.kill(), START_TIMEOUT_MS)
        const settle = (value: Xvfb | null) => {
            clearTimeout(timer)
            displayFd.destroy()
            resolve(value)
        }
        const gone = () => {
            running.delete(child)
            onGone()
            settle(null)
        }
        let written = ''
        displayFd.on('data', (chunk: Buffer) => {
            written += chunk.toString()
            const number = /^(\d+)\n/.exec(written)?.[1]
            if (number) settle({ display: `:${number}`, child })
        })
        child.once('error', gone)
        child.once('exit', gone)
        running.add(child)
        killRunningOnExit()
        child.unref()
    })
}
