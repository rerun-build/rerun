import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_CONNECTION_MODELS, KIMI_REGION, PROVIDER_LABELS } from '@rerun/contracts'
import { connectionDir, kimiHomeDir, kimiSignInDir } from '../config/paths.js'
import { withoutAnsi } from '../lib/ansi.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { ensureKimiInstalled, kimiLoginArgs, kimiProcessEnv } from '../runtime/kimi-cli.js'
import { readKimiAccount } from './kimi-account.js'
import { KIMI_ACCOUNT_KEY, KIMI_REFRESH_KEY, KIMI_REGION_KEY, lockKimiCredentials } from './kimi-auth.js'
import { runCliHomeReplaced } from './connection-hooks.js'
import { getConnection, listConnections } from './registry.js'
import { createConnection, updateConnectionKeys } from './store.js'
import type { LoadedConnection } from './types.js'

// `kimi login` runs a device code flow: it prints Kimi's link and a code, then waits on its own for the
// person to approve it on kimi.ai and exits once it has written its tokens. Nothing comes back to the
// box but that exit: the screen polls, and a session lost (expired, killed, the engine restarted)
// answers `expired`, so the screen asks for a new code.
const LINK_TIMEOUT_MS = 30_000
const LIFETIME_GRACE_MS = 2_000
// What Kimi gives a device code (2.10.1: "Code expires in 1800s"), and the most a session is kept.
const KIMI_SIGN_IN_TTL_MS = 30 * 60_000
// A poll that lost the answer saying the connection was stored still finds it this long after.
const CONNECTED_KEPT_MS = 5 * 60_000
const POLL_INTERVAL_MS = 5_000
const OUTPUT_CAP = 64 * 1024
// Each sign-in holds a process. Past this many, the oldest one nobody is finishing gives way: a code
// asked again from a phone, a tab left open.
const MAX_SESSIONS = 4

export type KimiSignInErrorCode = 'expired' | 'account_already_connected' | 'not_kimi' | 'busy'

export class KimiSignInError extends Error {
    constructor(
        readonly code: KimiSignInErrorCode,
        message: string,
    ) {
        super(message)
    }
}

type Session = {
    id: string
    home: string
    child: ChildProcess
    output: string
    exited: boolean
    exitCode: number | null
    expiresAt: number
    finishing: Promise<KimiSignInPoll> | null
    connectionId: string | null
    timer?: NodeJS.Timeout
}

const sessions = new Map<string, Session>()
// Sign-ins between their call and their process (the CLI downloads on the first one): they count already.
let starting = 0

const KIMI_LINK = /https:\/\/www\.kimi\.ai\/code\/authorize_device\?user_code=([A-Za-z0-9-]+)/
const CODE_LIFETIME = /expires in (\d+)\s*s/i
const LOGGED_IN = /Logged in to managed:kimi-code\./

const plainOutput = (session: Session) => withoutAnsi(session.output)

function keepFor(session: Session, ms: number): void {
    clearTimeout(session.timer)
    session.timer = setTimeout(() => void forget(session), ms)
    session.timer.unref()
}

async function forget(session: Session): Promise<void> {
    clearTimeout(session.timer)
    if (sessions.get(session.id) === session) sessions.delete(session.id)
    if (!session.exited) session.child.kill('SIGKILL')
    await rm(session.home, { recursive: true, force: true }).catch(() => {})
}

type DeviceCode = { verificationUrl: string; userCode: string; lifetimeMs: number }

// The link comes first, the code's lifetime on a line of its own after it: a lifetime that never
// shows leaves the session's own.
function waitForCode(session: Session): Promise<DeviceCode> {
    return new Promise((resolve, reject) => {
        let grace: NodeJS.Timeout | undefined
        const answer = (link: RegExpExecArray) => {
            done()
            resolve({ verificationUrl: link[0], userCode: link[1] ?? '', lifetimeMs: Number(CODE_LIFETIME.exec(plainOutput(session))?.[1] ?? 0) * 1000 })
        }
        const check = () => {
            const output = plainOutput(session)
            const link = KIMI_LINK.exec(output)
            if (link && (CODE_LIFETIME.test(output) || session.exited)) answer(link)
            else if (link) grace ??= setTimeout(() => answer(link), LIFETIME_GRACE_MS)
            else if (session.exited) {
                done()
                reject(new Error(`Kimi Code exited before showing a sign-in code (code ${session.exitCode})`))
            }
        }
        const timer = setTimeout(() => {
            done()
            reject(new Error('Kimi Code showed no sign-in code in time'))
        }, LINK_TIMEOUT_MS)
        const done = () => {
            clearTimeout(timer)
            clearTimeout(grace)
            session.child.stdout?.off('data', check)
            session.child.stderr?.off('data', check)
            session.child.off('close', check)
        }
        session.child.stdout?.on('data', check)
        session.child.stderr?.on('data', check)
        session.child.on('close', check)
        check()
    })
}

export type KimiSignInStart = { signInId: string; verificationUrl: string; userCode: string; expiresAt: number; pollIntervalMs: number }

// Synchronous, so two starts at once never both take the last place. A sign-in already stored holds
// no process: it takes no place.
function takePlace(): void {
    const holding = () => [...sessions.values()].filter(session => !session.connectionId)
    while (holding().length + starting >= MAX_SESSIONS) {
        const oldest = holding()
            .filter(session => !session.finishing)
            .sort((a, b) => a.expiresAt - b.expiresAt)[0]
        if (!oldest) throw new KimiSignInError('busy', 'Too many Kimi sign-ins in progress on this machine')
        void forget(oldest)
    }
    starting++
}

export async function startKimiSignIn(): Promise<KimiSignInStart> {
    takePlace()
    let session: Session
    try {
        session = await spawnSignIn()
    } finally {
        starting--
    }
    try {
        const { verificationUrl, userCode, lifetimeMs } = await waitForCode(session)
        if (lifetimeMs > 0 && Date.now() + lifetimeMs < session.expiresAt) {
            session.expiresAt = Date.now() + lifetimeMs
            keepFor(session, lifetimeMs)
        }
        return { signInId: session.id, verificationUrl, userCode, expiresAt: session.expiresAt, pollIntervalMs: POLL_INTERVAL_MS }
    } catch (error) {
        await forget(session)
        throw error
    }
}

async function spawnSignIn(): Promise<Session> {
    const bin = await ensureKimiInstalled()
    const id = randomBytes(16).toString('hex')
    const home = kimiSignInDir(id)
    await rm(home, { recursive: true, force: true })
    await mkdir(home, { recursive: true, mode: 0o700 })
    const child = spawn(bin, kimiLoginArgs(), { cwd: home, env: kimiProcessEnv(home), stdio: ['ignore', 'pipe', 'pipe'] })
    const session: Session = { id, home, child, output: '', exited: false, exitCode: null, expiresAt: Date.now() + KIMI_SIGN_IN_TTL_MS, finishing: null, connectionId: null }
    keepFor(session, KIMI_SIGN_IN_TTL_MS)
    // The line that says how the sign-in ended comes last: what is kept is the end.
    const collect = (chunk: Buffer) => {
        session.output = (session.output + chunk.toString('utf8')).slice(-OUTPUT_CAP)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    // `close` rather than `exit`: by then the CLI's last line ("Logged in…") has been read.
    child.on('close', code => {
        session.exited = true
        session.exitCode = code
    })
    child.on('error', err => {
        session.exited = true
        logger.warn({ err }, 'kimi sign-in process failed')
    })
    sessions.set(id, session)
    return session
}

function expired(): KimiSignInError {
    return new KimiSignInError('expired', 'This Kimi sign-in has expired: start it again')
}

// One Kimi account per connection: a second sign-in of the same account would share its limits.
async function assertAccountFree(accountId: string, except: string | undefined): Promise<void> {
    if (!accountId) return
    const taken = (await listConnections()).find(connection => connection.id !== except && connection.config.provider === 'kimi' && connection.env[KIMI_ACCOUNT_KEY] === accountId)
    if (taken) throw new KimiSignInError('account_already_connected', `This Kimi account is already connected here (${taken.config.name})`)
}

// The sign-in's folder becomes the connection's: the CLI's tokens, settings and region move with it.
async function adoptHome(session: Session, connectionId: string): Promise<void> {
    const target = kimiHomeDir(connectionId)
    await rm(target, { recursive: true, force: true })
    await rename(session.home, target)
    await lockKimiCredentials(target)
}

export type KimiSignInTarget = { connectionId?: string; name?: string }

// `justConnected` is true on the one poll that stored the connection: what follows a connection (the
// box default, the hub told) happens once.
export type KimiSignInPoll = { status: 'pending' } | { status: 'connected'; connection: LoadedConnection; justConnected: boolean }

async function finish(session: Session, { connectionId, name }: KimiSignInTarget): Promise<KimiSignInPoll> {
    if (connectionId) {
        const existing = await getConnection(connectionId)
        if (existing.config.provider !== 'kimi') throw new KimiSignInError('not_kimi', 'This connection is not a Kimi Code plan')
    }
    const account = await readKimiAccount(session.home)
    if (!account) throw expired()
    await assertAccountFree(account.accountId, connectionId)
    const keys = { [KIMI_REFRESH_KEY]: account.refreshToken, [KIMI_REGION_KEY]: KIMI_REGION, ...(account.accountId ? { [KIMI_ACCOUNT_KEY]: account.accountId } : {}) }
    if (connectionId) {
        await runCliHomeReplaced(connectionId)
        await adoptHome(session, connectionId)
        await updateConnectionKeys(connectionId, { set: keys, remove: [] })
        session.connectionId = connectionId
        return { status: 'connected', connection: await getConnection(connectionId), justConnected: true }
    }
    // The folder is in place before the connection shows: nothing starts the CLI on a home about to be replaced.
    const id = newId()
    await mkdir(connectionDir(id), { recursive: true, mode: 0o700 })
    try {
        await adoptHome(session, id)
        const connection = await createConnection({ name: name ?? PROVIDER_LABELS.kimi, provider: 'kimi', models: DEFAULT_CONNECTION_MODELS.kimi, extraModels: [], keys }, id)
        session.connectionId = id
        return { status: 'connected', connection, justConnected: true }
    } catch (error) {
        await rm(connectionDir(id), { recursive: true, force: true }).catch(() => {})
        throw error
    }
}

export async function pollKimiSignIn(signInId: string, target: KimiSignInTarget = {}): Promise<KimiSignInPoll> {
    const session = sessions.get(signInId)
    if (!session) throw expired()
    if (session.connectionId) return { status: 'connected', connection: await getConnection(session.connectionId), justConnected: false }
    // Two polls at once while the connection is being stored: both get its answer, one stores it.
    if (session.finishing) return session.finishing.then(answer => (answer.status === 'connected' ? { ...answer, justConnected: false } : answer))
    if (!session.exited) {
        if (session.expiresAt > Date.now()) return { status: 'pending' }
        await forget(session)
        throw expired()
    }
    if (session.exitCode !== 0 || !LOGGED_IN.test(plainOutput(session))) {
        logger.info({ exitCode: session.exitCode, output: plainOutput(session).trim().split('\n').slice(-2).join(' | ') }, 'kimi sign-in ended without an account')
        await forget(session)
        throw expired()
    }
    session.finishing = finish(session, target)
    try {
        const answer = await session.finishing
        keepFor(session, CONNECTED_KEPT_MS)
        return answer
    } catch (error) {
        await forget(session)
        throw error
    } finally {
        session.finishing = null
    }
}

export async function cancelKimiSignIn(signInId: string): Promise<void> {
    const session = sessions.get(signInId)
    if (session) await forget(session)
}

// The engine stops: no sign-in outlives it, and their folders hold half a sign-in.
export async function closeKimiSignIns(): Promise<void> {
    await Promise.all([...sessions.values()].map(forget))
}

// What a sign-in left behind when the engine went down in the middle of it.
export async function clearAbandonedKimiSignIns(): Promise<void> {
    await rm(resolve(kimiSignInDir('x'), '..'), { recursive: true, force: true }).catch(() => {})
}
