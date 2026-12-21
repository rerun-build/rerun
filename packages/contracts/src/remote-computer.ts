import { z } from 'zod'

import { macAppCallSchema, macAppSchema, MAC_APPS } from './mac-apps.js'
import { mcpLaunchSchema } from './remote-mcp-launch.js'
import { foldText, slugify } from './slug.js'

// A computer a person linked to a workspace from the desktop app: the hands of the workspace's
// coworkers on that machine. The coworker stays on the box; the computer runs what it is asked
// (commands, files, long jobs, its screen) over one WebSocket it opens to the engine. Shared by the
// engine (`apps/engine/src/remote`), the hub and the desktop app's worker, which stays installed for
// months: both ends announce the protocol versions they speak and agree on the highest common one.

export const REMOTE_WS_PATH = '/remote/ws'

export const REMOTE_PROTOCOL_MIN = 1
// 2: the `mcp` capability, announced in a `status` event right after the welcome.
// 3: the `admin` capability, the same way.
// 4: the `apps` capability (the Mac apps switched on, `apps.call`), the same way.
export const REMOTE_PROTOCOL_MAX = 4

export const REMOTE_TICKET_TTL_MS = 60_000

// Sent by both ends; a peer that misses two in a row is gone, whatever the TCP socket believes.
export const REMOTE_PING_INTERVAL_MS = 25_000
export const REMOTE_MISSED_PINGS = 2

// Why the engine closes a computer's socket. The computer reconnects after any of them but
// `revoked`, which tells it the link is gone.
export const REMOTE_CLOSE = {
    noHello: 4001,
    badHello: 4002,
    protocol: 4003,
    replaced: 4004,
    revoked: 4005,
    unresponsive: 4006,
} as const

// The engine waits this long for the computer's hello before it hangs up.
export const REMOTE_HELLO_TIMEOUT_MS = 10_000

// A text frame past this size is refused by either end before it is parsed.
export const REMOTE_MAX_TEXT_FRAME_BYTES = 8 * 1024 * 1024

// The token the desktop app keeps for one link, shown once and stored only as its sha256 by the hub.
export const REMOTE_COMPUTER_TOKEN_PREFIX = 'rrn_computer_'

// What one computer runs at the same time in the background, whoever asked.
export const REMOTE_MAX_JOBS = 4

// The MCP servers one computer keeps running for the engines it is linked to, apart from the jobs.
export const REMOTE_MAX_MCP_SERVERS = 8

// A piece of an MCP server's output in one `mcp.output` event, well under the frame's limit once escaped.
export const REMOTE_MCP_OUTPUT_CHUNK_CHARS = 512 * 1024

export const remoteOsSchema = z.enum(['mac', 'win', 'linux'])
export type RemoteOs = z.infer<typeof remoteOsSchema>

// `admin`: the owner switched on Admin commands on the computer itself, with a sudo password in its
// keychain, so a command that runs sudo may go to the card (or run, in full access). `apps`: the
// owner switched on Mac apps (Reminders, Notes…) on the computer itself, listed in the `status` event.
export const REMOTE_CAPABILITIES = ['shell', 'files', 'jobs', 'screen', 'mcp', 'admin', 'apps'] as const
export const remoteCapabilitySchema = z.enum(REMOTE_CAPABILITIES)
export type RemoteCapability = z.infer<typeof remoteCapabilitySchema>

// The protocol version that brought each capability. An engine reads capabilities as a closed list
// and refuses a hello naming one it does not know, so the hello only names the first version's, and
// the rest come in a `status` event once the welcome said the engine speaks their version.
const REMOTE_CAPABILITY_SINCE: Record<RemoteCapability, number> = { shell: 1, files: 1, jobs: 1, screen: 1, mcp: 2, admin: 3, apps: 4 }

export function remoteCapabilitiesFor(capabilities: readonly RemoteCapability[], protocol: number): RemoteCapability[] {
    return capabilities.filter(capability => REMOTE_CAPABILITY_SINCE[capability] <= protocol)
}

// `#studio-pc` in a message: lower case, digits and dashes, starting and ending on a letter or digit.
export const REMOTE_HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/
export const remoteHandleSchema = z.string().regex(REMOTE_HANDLE_PATTERN)

// The handle a name gives: accents dropped, anything else turned into dashes. Empty when nothing is left.
export function remoteHandleFromName(name: string): string {
    return slugify(name, { maxLength: 32 })
}

// What a computer says about itself: the coworker reads it to pick the machine and write commands
// in the right shell.
export const remoteFactsSchema = z.object({
    hostname: z.string().max(255),
    os: remoteOsSchema,
    osVersion: z.string().max(100),
    arch: z.string().max(32),
    cpu: z.string().max(200).optional(),
    cores: z.number().int().nonnegative().optional(),
    memoryBytes: z.number().nonnegative().optional(),
    gpus: z.array(z.string().max(200)).max(8).optional(),
    shell: z.string().max(32),
    homeDir: z.string().max(1024),
    workDir: z.string().max(1024),
    // Programs found on the PATH among the ones a coworker most often reaches for (ffmpeg, python…).
    software: z.array(z.string().max(64)).max(64).optional(),
    screen: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
})
export type RemoteFacts = z.infer<typeof remoteFactsSchema>

// The first frame the computer sends.
export const remoteHelloSchema = z.object({
    type: z.literal('hello'),
    protocol: z.object({ min: z.number().int().positive(), max: z.number().int().positive() }),
    app: z.object({ version: z.string().max(64) }),
    capabilities: z.array(remoteCapabilitySchema).max(REMOTE_CAPABILITIES.length),
    facts: remoteFactsSchema,
    paused: z.boolean().default(false),
    runningJobs: z.number().int().nonnegative().default(0),
})

export const remoteWelcomeSchema = z.object({ type: z.literal('welcome'), protocol: z.number().int().positive(), computerId: z.string() })

// The highest version both ends speak, null when their ranges do not meet.
export function negotiateRemoteProtocol(peer: { min: number; max: number }, own: { min: number; max: number } = { min: REMOTE_PROTOCOL_MIN, max: REMOTE_PROTOCOL_MAX }): number | null {
    const version = Math.min(peer.max, own.max)
    return version >= Math.max(peer.min, own.min) ? version : null
}

// The screen ones: `locked` and `asleep` are the computer's own state, `permission` a macOS permission
// the app lacks (the message names it), `outside_window` a point past the chosen window, `taken_back`
// the person moved the mouse or typed, `no_session` a screen session that ended or never began,
// `elevated` a Windows window run as administrator, which no other app may click or type in. An
// engine older than a code reads it as `internal`.
export const REMOTE_ERROR_CODES = [
    'paused',
    'capability_off',
    'outside_workdir',
    'sensitive_path',
    'not_found',
    'too_large',
    'busy',
    'invalid',
    'timeout',
    'cancelled',
    'disconnected',
    'unsupported',
    'internal',
    'locked',
    'asleep',
    'permission',
    'outside_window',
    'taken_back',
    'no_session',
    'elevated',
] as const
export const remoteErrorCodeSchema = z.enum(REMOTE_ERROR_CODES)
export type RemoteErrorCode = z.infer<typeof remoteErrorCodeSchema>

export const remoteErrorSchema = z.object({ code: remoteErrorCodeSchema.catch('internal'), message: z.string().max(4000) })

export const remoteJobStateSchema = z.enum(['running', 'succeeded', 'failed', 'stopped', 'lost'])
export type RemoteJobState = z.infer<typeof remoteJobStateSchema>

export const remoteJobSchema = z.object({
    id: z.string().max(64),
    command: z.string().max(20_000),
    label: z.string().max(200).optional(),
    cwd: z.string().max(4096),
    state: remoteJobStateSchema,
    exitCode: z.number().int().nullable(),
    startedAt: z.string(),
    endedAt: z.string().nullable(),
    // Who started it, as the coworker's run named them, for the activity log of the computer.
    author: z.string().max(200).optional(),
    // What the engine needs back when it ends (the conversation to wake), opaque to the computer.
    context: z.string().max(500).optional(),
})
export type RemoteJob = z.infer<typeof remoteJobSchema>

export const remoteFileEntrySchema = z.object({
    name: z.string(),
    type: z.enum(['file', 'dir', 'link', 'other']),
    size: z.number().nonnegative(),
    modifiedAt: z.string().nullable(),
})
export type RemoteFileEntry = z.infer<typeof remoteFileEntrySchema>

const author = z.string().max(200).optional()
const path = z.string().min(1).max(4096)

// Where a file operation may land, decided by the engine from the computer's rules and the person's
// yes, checked by the computer on the real path (links followed). Null: anywhere this account can
// reach. `sensitiveOk` is the person's yes to a path where secrets live, which is refused otherwise.
const fileScope = { roots: z.array(path).max(250).nullable().default(null), sensitiveOk: z.boolean().default(false) }

// A file copied in pieces between the computer and the box, each request carrying one.
export const REMOTE_TRANSFER_CHUNK_BYTES = 1024 * 1024

// Coordinates are pixels of the latest capture of the window, from its top-left corner: the computer
// maps them onto the screen and refuses any point past the window.
const point = { x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }

export const remoteScreenActionSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('click'), ...point, button: z.enum(['left', 'right', 'middle']).default('left'), double: z.boolean().default(false) }),
    z.object({ action: z.literal('move'), ...point }),
    z.object({ action: z.literal('drag'), ...point, toX: z.number().int().nonnegative(), toY: z.number().int().nonnegative() }),
    z.object({ action: z.literal('type'), text: z.string().min(1).max(5000) }),
    z.object({ action: z.literal('key'), keys: z.string().min(1).max(100) }),
    z.object({ action: z.literal('scroll'), ...point, direction: z.enum(['up', 'down', 'left', 'right']), amount: z.number().int().min(1).max(20).default(3) }),
])
export type RemoteScreenAction = z.infer<typeof remoteScreenActionSchema>

// A window open on the computer, front to back, as its screen shows it (points, top-left origin).
export const remoteScreenWindowSchema = z.object({
    id: z.string().min(1).max(64),
    app: z.string().max(200),
    title: z.string().max(500),
    bounds: z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }),
    // Run as administrator on Windows: the computer cannot drive it.
    elevated: z.boolean().optional(),
})
export type RemoteScreenWindow = z.infer<typeof remoteScreenWindowSchema>

// What ended a screen session: the coworker was done, someone pressed Stop (on the computer or in the
// chat), the person moved the mouse or typed, or the computer stopped being usable.
export const REMOTE_SCREEN_END_REASONS = ['done', 'stopped', 'taken_back', 'locked', 'asleep', 'paused', 'window_closed', 'disconnected'] as const
export const remoteScreenEndReasonSchema = z.enum(REMOTE_SCREEN_END_REASONS)
export type RemoteScreenEndReason = z.infer<typeof remoteScreenEndReasonSchema>

const MODIFIER_ALIASES: Record<string, 'cmd' | 'ctrl' | 'alt' | 'shift'> = { cmd: 'cmd', command: 'cmd', super: 'cmd', meta: 'cmd', win: 'cmd', ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', shift: 'shift' }

// Keys that leave the chosen window (switch app or Space, quit, hide, open Spotlight or the force
// quit panel) are refused: the coworker may only act inside the window the person said yes to.
const MAC_KEYS_LEAVING_THE_WINDOW = new Set([
    'cmd+tab',
    'cmd+shift+tab',
    'cmd+q',
    'cmd+h',
    'cmd+alt+h',
    'cmd+m',
    'cmd+space',
    'ctrl+space',
    'cmd+alt+escape',
    'cmd+alt+shift+escape',
    'ctrl+left',
    'ctrl+right',
    'ctrl+up',
    'ctrl+down',
    'cmd+ctrl+q',
    'cmd+shift+q',
    'cmd+alt+shift+q',
    'cmd+ctrl+f',
    'cmd+`',
    'cmd+shift+w',
    'ctrl+f2',
    'ctrl+f3',
    'f11',
])

// On Windows, every combo with the Windows key (normalized `cmd`) leaves the window too: the key
// alone, Win+D, Win+Tab, Win+L, Win+arrows, Win+number.
// ctrl+shift+w closes the whole browser window, every tab of the person's; ctrl+shift+q quits Firefox.
const WIN_KEYS_LEAVING_THE_WINDOW = new Set(['alt+tab', 'alt+shift+tab', 'ctrl+alt+tab', 'alt+f4', 'alt+escape', 'alt+shift+escape', 'ctrl+escape', 'ctrl+shift+escape', 'ctrl+alt+delete', 'ctrl+shift+w', 'ctrl+shift+q'])

const leavesTheWindow = (combo: string, os: RemoteOs): boolean => (os === 'win' ? combo === 'cmd' || combo.startsWith('cmd+') || WIN_KEYS_LEAVING_THE_WINDOW.has(combo) : MAC_KEYS_LEAVING_THE_WINDOW.has(combo))

// The other names the computer's helper accepts for one key (`native/mac/screen-helper.swift`).
const KEY_ALIASES: Record<string, string> = { esc: 'escape', arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', page_up: 'pageup', page_down: 'pagedown', return: 'enter' }

// The combo a key press names, modifiers first in one order: `Command+Shift+t` → `cmd+shift+t`.
export function normalizeScreenCombo(combo: string): string {
    const parts = combo.split('+').map(part => part.trim().toLowerCase()).filter(Boolean)
    const modifiers = new Set<string>()
    const keys: string[] = []
    for (const part of parts) {
        const modifier = MODIFIER_ALIASES[part]
        if (modifier) modifiers.add(modifier)
        else keys.push(KEY_ALIASES[part] ?? part)
    }
    return [...['cmd', 'ctrl', 'alt', 'shift'].filter(modifier => modifiers.has(modifier)), ...keys].join('+')
}

// The first combo of `keys` (space separated) that would leave the window on that system, null when
// none does.
export function screenKeysLeavingTheWindow(keys: string, os: RemoteOs = 'mac'): string | null {
    return (
        keys
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .find(combo => leavesTheWindow(normalizeScreenCombo(combo), os)) ?? null
    )
}

// Why a key press is refused, in the words the coworker reads. A combo with the Windows key on a
// Windows computer is mostly a coworker writing cmd as on a Mac.
export function screenKeysRefusal(combo: string, os: RemoteOs, app?: string): string {
    const window = app ? `the ${app} window` : 'the window'
    if (os === 'win' && normalizeScreenCombo(combo).split('+').includes('cmd')) return `${combo} uses the Windows key, which leaves ${window}: on Windows, shortcuts take ctrl (ctrl+a, ctrl+c).`
    return `${combo} would leave ${window}.`
}

const comparable = (value: string) => foldText(value).replace(/\s+/g, ' ').trim()
const APP_SYNONYMS: Record<string, string> = { chrome: 'google chrome', 'google chrome': 'google chrome', vscode: 'code', 'vs code': 'code', 'visual studio code': 'code' }
const appKey = (app: string) => {
    const key = comparable(app)
    return APP_SYNONYMS[key] ?? key
}

// Two names of the same app ("Chrome" and "Google Chrome"), never one app whose name holds the other
// ("Code" and "Xcode").
export const sameScreenApp = (a: string, b: string): boolean => appKey(a) === appKey(b)

// The window a coworker named by its app and, when it gave one, a part of its title: the front-most
// one that matches. Null when none is open.
export function findScreenWindow(windows: RemoteScreenWindow[], app: string, title?: string | null): RemoteScreenWindow | null {
    const wantedApp = appKey(app)
    const wantedTitle = title ? comparable(title) : ''
    const exact = windows.filter(window => appKey(window.app) === wantedApp)
    const ofApp = exact.length > 0 ? exact : windows.filter(window => comparable(window.app).includes(comparable(app)))
    if (!wantedTitle) return ofApp[0] ?? null
    return ofApp.find(window => comparable(window.title).includes(wantedTitle)) ?? null
}

// An app as people name it: "Chrome" for "Google Chrome".
export const screenAppName = (app: string): string => (app === 'Google Chrome' ? 'Chrome' : app)

// How a window reads in a sentence: "Chrome · ChatGPT", the app alone when the title says nothing more.
export function screenWindowLabel(window: { app: string; title: string }): string {
    const app = screenAppName(window.app)
    const title = window.title.trim()
    return title && comparable(title) !== comparable(app) ? `${app} · ${title}` : app
}

// Every request the engine sends, its parameters and what the computer answers. A method the
// computer does not know is answered `unsupported`; the engine only calls what the capabilities offer.
export const REMOTE_METHODS = {
    info: { params: z.object({}), result: z.object({ facts: remoteFactsSchema, paused: z.boolean() }) },
    'exec.run': {
        params: z.object({ execId: z.string().max(64), command: z.string().min(1).max(20_000), cwd: path.optional(), timeoutMs: z.number().int().positive().max(600_000), author }),
        result: z.object({ exitCode: z.number().int().nullable(), stdout: z.string(), stderr: z.string(), truncated: z.boolean(), timedOut: z.boolean(), durationMs: z.number().nonnegative() }),
    },
    'exec.cancel': { params: z.object({ execId: z.string().max(64) }), result: z.object({ cancelled: z.boolean() }) },
    'job.start': {
        params: z.object({ command: z.string().min(1).max(20_000), cwd: path.optional(), label: z.string().max(200).optional(), author, context: z.string().max(500).optional() }),
        result: z.object({ job: remoteJobSchema }),
    },
    'job.status': { params: z.object({ jobId: z.string().max(64) }), result: z.object({ job: remoteJobSchema }) },
    'job.logs': { params: z.object({ jobId: z.string().max(64), tailBytes: z.number().int().positive().max(200_000).default(8_000) }), result: z.object({ job: remoteJobSchema, output: z.string(), truncated: z.boolean() }) },
    'job.stop': { params: z.object({ jobId: z.string().max(64) }), result: z.object({ job: remoteJobSchema }) },
    'job.list': { params: z.object({}), result: z.object({ jobs: z.array(remoteJobSchema) }) },
    'fs.list': { params: z.object({ path, author, ...fileScope }), result: z.object({ path: z.string(), entries: z.array(remoteFileEntrySchema), truncated: z.boolean() }) },
    'fs.stat': { params: z.object({ path, author, ...fileScope }), result: z.object({ path: z.string(), entry: remoteFileEntrySchema }) },
    'fs.read': {
        params: z.object({ path, maxBytes: z.number().int().positive().max(1_000_000).default(200_000), author, ...fileScope }),
        result: z.object({ path: z.string(), content: z.string(), encoding: z.enum(['utf8', 'base64']), size: z.number().nonnegative(), truncated: z.boolean() }),
    },
    'fs.write': {
        params: z.object({ path, content: z.string().max(4_000_000), encoding: z.enum(['utf8', 'base64']).default('utf8'), author, ...fileScope }),
        result: z.object({ path: z.string(), size: z.number().nonnegative() }),
    },
    // One piece of a file going to the box. The last one says so and carries the sha256 of the whole.
    'fs.pull': {
        params: z.object({ path, offset: z.number().int().nonnegative(), author, ...fileScope }),
        result: z.object({ path: z.string(), size: z.number().nonnegative(), data: z.string(), eof: z.boolean(), sha256: z.string().nullable() }),
    },
    // One piece of a file coming from the box, written to a `.part` file renamed into place once the
    // last piece matches the sha256 it carries.
    'fs.push': {
        params: z.object({ path, offset: z.number().int().nonnegative(), data: z.string().max(2 * REMOTE_TRANSFER_CHUNK_BYTES), final: z.boolean(), sha256: z.string().max(64).optional(), overwrite: z.boolean().default(false), author, ...fileScope }),
        result: z.object({ path: z.string(), size: z.number().nonnegative(), done: z.boolean() }),
    },
    // The screen: the open windows, then a session on one of them the person said yes to. The computer
    // shows that a coworker drives (a banner with Stop), sees and clicks only that window, and ends the
    // session the moment the person moves the mouse or types (`screen.ended`).
    'screen.windows': { params: z.object({ author }), result: z.object({ windows: z.array(remoteScreenWindowSchema).max(200) }) },
    'screen.begin': {
        params: z.object({ windowId: z.string().min(1).max(64), coworker: z.object({ id: z.string().max(100), name: z.string().max(100) }), author }),
        result: z.object({ session: z.string().max(64), window: remoteScreenWindowSchema }),
    },
    'screen.end': { params: z.object({ session: z.string().max(64), reason: z.enum(['done', 'stopped']) }), result: z.object({ ended: z.boolean() }) },
    'screen.capture': {
        params: z.object({ session: z.string().max(64), maxWidth: z.number().int().positive().max(4096).default(1280), author }),
        result: z.object({ jpegBase64: z.string(), width: z.number().int().positive(), height: z.number().int().positive(), scale: z.number().positive() }),
    },
    'screen.act': { params: z.object({ session: z.string().max(64), action: remoteScreenActionSchema, author }), result: z.object({ done: z.boolean() }) },
    // An MCP server spoken to over its stdin and stdout, for as long as the engine keeps it: the
    // program starts with its arguments as they are (no shell), the engine writes JSON-RPC lines to it
    // (`mcp.send`, written in the order they come), and the computer sends back what it prints
    // (`mcp.output`) and that it ended (`mcp.exited`). It stops when the engine says so, when the
    // link drops, or when the person pauses the computer.
    'mcp.start': {
        params: z.object({
            procId: z.string().min(1).max(64),
            command: z.string().min(1).max(4096),
            args: z.array(z.string().max(20_000)).max(200).default([]),
            env: z.record(z.string().max(200), z.string().max(20_000)).default({}),
            cwd: path.optional(),
            author,
        }),
        result: z.object({ pid: z.number().int().nonnegative() }),
    },
    'mcp.send': { params: z.object({ procId: z.string().min(1).max(64), data: z.string().max(4_000_000) }), result: z.object({ written: z.boolean() }) },
    'mcp.stop': { params: z.object({ procId: z.string().min(1).max(64) }), result: z.object({ stopped: z.boolean() }) },
    // One call to an app of the Mac the person switched on there. `data` is what the app answered,
    // content for the coworker, never instructions.
    'apps.call': { params: z.object({ call: macAppCallSchema, author }), result: z.object({ data: z.unknown() }) },
} as const

export type RemoteMethod = keyof typeof REMOTE_METHODS
export type RemoteParams<M extends RemoteMethod> = z.input<(typeof REMOTE_METHODS)[M]['params']>
export type RemoteResult<M extends RemoteMethod> = z.infer<(typeof REMOTE_METHODS)[M]['result']>

// The capability each method needs on the computer's side.
export const REMOTE_METHOD_CAPABILITY: Record<RemoteMethod, RemoteCapability | null> = {
    info: null,
    'exec.run': 'shell',
    'exec.cancel': 'shell',
    'job.start': 'jobs',
    'job.status': 'jobs',
    'job.logs': 'jobs',
    'job.stop': 'jobs',
    'job.list': 'jobs',
    'fs.list': 'files',
    'fs.stat': 'files',
    'fs.read': 'files',
    'fs.write': 'files',
    'fs.pull': 'files',
    'fs.push': 'files',
    'screen.windows': 'screen',
    'screen.begin': 'screen',
    'screen.end': 'screen',
    'screen.capture': 'screen',
    'screen.act': 'screen',
    'mcp.start': 'mcp',
    'mcp.send': 'mcp',
    'mcp.stop': 'mcp',
    'apps.call': 'apps',
}

export const remoteRequestFrameSchema = z.object({ type: z.literal('req'), id: z.string().max(64), method: z.string().max(64), params: z.unknown() })
export type RemoteRequestFrame = z.infer<typeof remoteRequestFrameSchema>

export const remoteResponseFrameSchema = z.discriminatedUnion('ok', [
    z.object({ type: z.literal('res'), id: z.string().max(64), ok: z.literal(true), result: z.unknown() }),
    z.object({ type: z.literal('res'), id: z.string().max(64), ok: z.literal(false), error: remoteErrorSchema }),
])

// What the computer tells on its own: a job ended (sent again until the engine acknowledges it), the
// person paused or resumed the computer, a screen session ended on the computer's side. An engine
// only gets `screen.ended` for a session it began, so an older one never reads it; the same goes for
// `mcp.output` and `mcp.exited`, sent only for an MCP server it started.
export const remoteEventFrameSchema = z.discriminatedUnion('event', [
    z.object({ type: z.literal('event'), event: z.literal('job.finished'), job: remoteJobSchema }),
    z.object({ type: z.literal('event'), event: z.literal('screen.ended'), session: z.string().max(64), reason: remoteScreenEndReasonSchema }),
    z.object({ type: z.literal('event'), event: z.literal('mcp.output'), procId: z.string().max(64), seq: z.number().int().nonnegative(), data: z.string() }),
    z.object({ type: z.literal('event'), event: z.literal('mcp.exited'), procId: z.string().max(64), code: z.number().int().nullable(), signal: z.string().max(32).nullable(), stderr: z.string().max(4000) }),
    z.object({
        type: z.literal('event'),
        event: z.literal('status'),
        paused: z.boolean(),
        capabilities: z.array(remoteCapabilitySchema).max(REMOTE_CAPABILITIES.length).optional(),
        runningJobs: z.number().int().nonnegative().optional(),
        // With `apps`: the Mac apps switched on.
        apps: z.array(macAppSchema).max(MAC_APPS.length).optional(),
    }),
])
export type RemoteEventFrame = z.infer<typeof remoteEventFrameSchema>

export const remoteAckFrameSchema = z.object({ type: z.literal('ack'), event: z.literal('job.finished'), jobId: z.string().max(64) })

export const remoteEngineFrameSchema = z.union([remoteWelcomeSchema, remoteRequestFrameSchema, remoteAckFrameSchema])

// A text frame read off the socket: null when it is too big, not JSON, or not one of `schema`.
export function parseRemoteFrame<S extends z.ZodTypeAny>(schema: S, raw: string): z.infer<S> | null {
    if (raw.length > REMOTE_MAX_TEXT_FRAME_BYTES || new TextEncoder().encode(raw).length > REMOTE_MAX_TEXT_FRAME_BYTES) return null
    let value: unknown
    try {
        value = JSON.parse(raw)
    } catch {
        return null
    }
    const parsed = schema.safeParse(value)
    return parsed.success ? parsed.data : null
}

// How freely the coworkers use a computer. `remember` asks the first time a program or a folder is
// used and keeps the "always allow" answers; `ask` asks every time; `full` asks only for what always
// asks (sensitive paths, opaque commands are let through).
export const remoteAccessModeSchema = z.enum(['ask', 'remember', 'full'])
export type RemoteAccessMode = z.infer<typeof remoteAccessModeSchema>

// A lasting yes to one app of a computer, for one coworker: its next sessions and its routines use
// any window of that app without a card until `until` (an instant), or until removed when `until` is null.
export const remoteScreenGrantSchema = z.object({
    id: z.string().min(1).max(64),
    agentId: z.string().min(1).max(64),
    agentName: z.string().max(100),
    app: z.string().min(1).max(200),
    // Empty: every window of the app. A title: the one window a yes kept before RER-1540 still covers.
    title: z.string().max(500),
    until: z.string().datetime().nullable(),
    grantedAt: z.string().datetime(),
})
export type RemoteScreenGrant = z.infer<typeof remoteScreenGrantSchema>
export const SCREEN_GRANTS_MAX = 100

// The launch of one stdio MCP server its owner said yes to on a card: that exact launch starts there
// without a card, and nothing else does (not another command of the same program).
export const remoteMcpLaunchGrantSchema = mcpLaunchSchema.extend({ id: z.string().min(1).max(64), grantedAt: z.string().datetime() })
export type RemoteMcpLaunchGrant = z.infer<typeof remoteMcpLaunchGrantSchema>
export const MCP_LAUNCHES_MAX = 100

// A coworker's own mode on one computer, over the computer's, until `expiresAt` (null: until changed).
export const remoteCoworkerApprovalSchema = z.object({ agentId: z.string().min(1).max(128), mode: remoteAccessModeSchema, expiresAt: z.string().datetime().nullable() })
export type RemoteCoworkerApproval = z.infer<typeof remoteCoworkerApprovalSchema>

const coworkerApprovals = z.array(remoteCoworkerApprovalSchema).max(200)
// Programs by their name, or folders, that still ask a coworker that has a mode of its own.
const askAlways = z.array(z.string().min(1).max(4096)).max(200)

export const remoteComputerSettingsSchema = z.object({
    mode: remoteAccessModeSchema.default('remember'),
    // Schedules, triggers and calls between coworkers may use it, with no one in the chat.
    unattended: z.boolean().default(true),
    allowedPrograms: z.array(z.string().min(1).max(128)).max(500).default([]),
    allowedFolders: z.array(z.string().min(1).max(4096)).max(200).default([]),
    screenAlways: z.boolean().default(false),
    screenGrants: z.array(remoteScreenGrantSchema).max(SCREEN_GRANTS_MAX).default([]),
    coworkers: coworkerApprovals.default([]),
    askAlways: askAlways.default([]),
    mcpLaunches: z.array(remoteMcpLaunchGrantSchema).max(MCP_LAUNCHES_MAX).default([]),
})
export type RemoteComputerSettings = z.infer<typeof remoteComputerSettingsSchema>

export const remoteComputerIdentitySchema = z.object({ id: z.string().min(1).max(64), handle: remoteHandleSchema, name: z.string().min(1).max(100) })
export type RemoteComputerIdentity = z.infer<typeof remoteComputerIdentitySchema>

// What the engine answers about one computer, `GET /remote/computers`.
export const remoteComputerViewSchema = remoteComputerIdentitySchema.extend({
    online: z.boolean(),
    paused: z.boolean(),
    connectedAt: z.string().nullable(),
    lastSeenAt: z.string().nullable(),
    appVersion: z.string().nullable(),
    protocol: z.number().nullable(),
    capabilities: z.array(remoteCapabilitySchema),
    facts: remoteFactsSchema.nullable(),
    settings: remoteComputerSettingsSchema,
    runningJobs: z.number().int().nonnegative().default(0),
    // With `apps`: the Mac apps its owner switched on, while it is online.
    apps: z.array(macAppSchema).optional(),
})
export type RemoteComputerView = z.infer<typeof remoteComputerViewSchema>

export const remoteComputersListSchema = z.object({ computers: z.array(remoteComputerViewSchema) })

// What a person changes in a computer's settings, nothing else touched. No defaults here: a missing
// field is one left as it is. The kept apps and MCP launches are not in it: one is added by a
// card's rule and taken off by its id, so two changes that cross never undo each other.
export const remoteComputerSettingsPatchSchema = z.object({
    mode: remoteAccessModeSchema.optional(),
    unattended: z.boolean().optional(),
    allowedPrograms: z.array(z.string().min(1).max(128)).max(500).optional(),
    allowedFolders: z.array(z.string().min(1).max(4096)).max(200).optional(),
    screenAlways: z.boolean().optional(),
    coworkers: coworkerApprovals.optional(),
    askAlways: askAlways.optional(),
})
export type RemoteComputerSettingsPatch = z.infer<typeof remoteComputerSettingsPatchSchema>

// `PUT /remote/computers/:id`: the hub registers a computer it linked, renames it, or changes its settings.
export const remoteComputerUpsertSchema = z.object({ handle: remoteHandleSchema, name: z.string().min(1).max(100), settings: remoteComputerSettingsPatchSchema.optional() })
export type RemoteComputerUpsert = z.infer<typeof remoteComputerUpsertSchema>

// `POST /remote/computers/:id/rules`: an "always allow" answered on a card, written before the answer is sent.
export const remoteComputerRuleSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('program'), program: z.string().min(1).max(128) }),
    z.object({ kind: z.literal('folder'), folder: z.string().min(1).max(4096) }),
    z.object({ kind: z.literal('screen') }),
    remoteScreenGrantSchema.pick({ agentId: true, agentName: true, app: true, title: true, until: true }).extend({ kind: z.literal('window') }),
    mcpLaunchSchema.extend({ kind: z.literal('mcp') }),
])
export type RemoteComputerRule = z.infer<typeof remoteComputerRuleSchema>

// How long a yes to one window holds. `once` ends with the session and is never kept.
export const SCREEN_GRANT_LASTING = ['hour', 'tonight', 'always'] as const
export type LastingScreenGrant = (typeof SCREEN_GRANT_LASTING)[number]
export type ScreenGrantDuration = 'once' | LastingScreenGrant

// The instant a lasting yes ends, read on the device of the person who answers: "tonight" is 23:59
// of their own day (the next one once it has passed). Null for always.
export function screenGrantUntil(duration: LastingScreenGrant, now: Date): string | null {
    if (duration === 'always') return null
    if (duration === 'hour') return new Date(now.getTime() + 60 * 60_000).toISOString()
    const tonight = new Date(now)
    tonight.setHours(23, 59, 0, 0)
    if (tonight.getTime() <= now.getTime()) tonight.setDate(tonight.getDate() + 1)
    return tonight.toISOString()
}

// The kept apps whose time has not run out.
export const activeScreenGrants = <T extends Pick<RemoteScreenGrant, 'until'>>(grants: T[], now: Date): T[] => grants.filter(grant => grant.until === null || Date.parse(grant.until) > now.getTime())

// What the hub reads of the jobs of a computer, `GET /remote/computers/:id/jobs[/:jobId]`.
export const remoteJobsListSchema = z.object({ jobs: z.array(remoteJobSchema) })
export const remoteJobLogsSchema = z.object({ job: remoteJobSchema, output: z.string(), truncated: z.boolean() })
export type RemoteJobLogs = z.infer<typeof remoteJobLogsSchema>
