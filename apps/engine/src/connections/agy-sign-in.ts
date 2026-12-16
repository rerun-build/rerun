import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ANTIGRAVITY_CODE_MAX_LENGTH, DEFAULT_CONNECTION_MODELS, PROVIDER_LABELS } from '@rerun/contracts'
import { agyHomeDir, agySignInDir, connectionDir } from '../config/paths.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { agyAcpArgs, agyProcessEnv, ensureAgyInstalled } from '../runtime/agy-cli.js'
import { AGY_EMAIL_KEY, AGY_REFRESH_KEY, lockAgyTokenFile, readAgyAccount } from './agy-auth.js'
import { runAgyHomeReplaced } from './connection-hooks.js'
import { getConnection, listConnections } from './registry.js'
import { createConnection, updateConnectionKeys } from './store.js'
import type { LoadedConnection } from './types.js'

// Google's link must show within this long, and the person has this long to paste the code back. The
// code is bound to the process that printed the link (PKCE): the process waits with it, and a session
// lost (expired, killed, the engine restarted) answers `expired`, so the screen asks for a new link.
const LINK_TIMEOUT_MS = 30_000
const AGY_SIGN_IN_TTL_MS = 10 * 60_000
const CODE_TIMEOUT_MS = 60_000
const OUTPUT_CAP = 64 * 1024
// Each sign-in holds a process. Past this many, the oldest one nobody is finishing gives way: a link
// asked again from a phone, a tab left open.
const MAX_SESSIONS = 4

export type AgySignInErrorCode = 'expired' | 'code_refused' | 'account_already_connected' | 'not_antigravity' | 'busy'

export class AgySignInError extends Error {
    constructor(
        readonly code: AgySignInErrorCode,
        message: string,
    ) {
        super(message)
    }
}

type Session = { id: string; home: string; child: ChildProcess; output: string; exited: boolean; exitCode: number | null; expiresAt: number; submitting: boolean; timer: NodeJS.Timeout }

const sessions = new Map<string, Session>()
// Sign-ins between their call and their process (the CLI downloads on the first one): they count already.
let starting = 0

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g
const GOOGLE_LINK = /https:\/\/accounts\.google\.com\/o\/oauth2\/(?:v2\/)?auth\?[^\s"'<>]+/

// Lets the person pick which of the accounts signed in on their browser: a Workspace account would be
// served the free tier, whatever its Workspace plan.
export function withAccountChooser(link: string): string {
    const url = new URL(link)
    const prompts = new Set((url.searchParams.get('prompt') ?? '').split(' ').filter(Boolean))
    prompts.add('select_account')
    url.searchParams.set('prompt', [...prompts].join(' '))
    return url.toString()
}

async function forget(session: Session): Promise<void> {
    clearTimeout(session.timer)
    sessions.delete(session.id)
    if (!session.exited) session.child.kill('SIGKILL')
    await rm(session.home, { recursive: true, force: true }).catch(() => {})
}

function waitForLink(session: Session): Promise<string> {
    return new Promise((resolve, reject) => {
        const check = () => {
            const link = GOOGLE_LINK.exec(session.output.replace(ANSI, ''))?.[0]
            if (link) {
                done()
                resolve(link)
            } else if (session.exited) {
                done()
                reject(new Error(`Antigravity exited before showing a sign-in link (code ${session.exitCode})`))
            }
        }
        const timer = setTimeout(() => {
            done()
            reject(new Error('Antigravity showed no sign-in link in time'))
        }, LINK_TIMEOUT_MS)
        const done = () => {
            clearTimeout(timer)
            session.child.stdout?.off('data', check)
            session.child.stderr?.off('data', check)
            session.child.off('exit', check)
        }
        session.child.stdout?.on('data', check)
        session.child.stderr?.on('data', check)
        session.child.on('exit', check)
        check()
    })
}

export type AgySignInStart = { signInId: string; verificationUrl: string; expiresAt: number }

// Synchronous, so two starts at once never both take the last place.
function takePlace(): void {
    while (sessions.size + starting >= MAX_SESSIONS) {
        const oldest = [...sessions.values()].filter(session => !session.submitting).sort((a, b) => a.expiresAt - b.expiresAt)[0]
        if (!oldest) throw new AgySignInError('busy', 'Too many Google sign-ins in progress on this machine')
        void forget(oldest)
    }
    starting++
}

export async function startAgySignIn(): Promise<AgySignInStart> {
    takePlace()
    let session: Session
    try {
        session = await spawnSignIn()
    } finally {
        starting--
    }
    try {
        const link = await waitForLink(session)
        return { signInId: session.id, verificationUrl: withAccountChooser(link), expiresAt: session.expiresAt }
    } catch (error) {
        await forget(session)
        throw error
    }
}

async function spawnSignIn(): Promise<Session> {
    const bin = await ensureAgyInstalled()
    const id = randomBytes(16).toString('hex')
    const home = agySignInDir(id)
    await rm(home, { recursive: true, force: true })
    await mkdir(home, { recursive: true, mode: 0o700 })
    const child = spawn(bin, agyAcpArgs(home, ['--login']), { cwd: home, env: agyProcessEnv(home, { signIn: true }), stdio: ['pipe', 'pipe', 'pipe'] })
    const expiresAt = Date.now() + AGY_SIGN_IN_TTL_MS
    const session: Session = { id, home, child, output: '', exited: false, exitCode: null, expiresAt, submitting: false, timer: setTimeout(() => void forget(session), AGY_SIGN_IN_TTL_MS) }
    session.timer.unref()
    const collect = (chunk: Buffer) => {
        if (session.output.length < OUTPUT_CAP) session.output += chunk.toString('utf8')
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('exit', code => {
        session.exited = true
        session.exitCode = code
    })
    child.on('error', err => {
        session.exited = true
        logger.warn({ err }, 'antigravity sign-in process failed')
    })
    sessions.set(id, session)
    return session
}

function liveSession(id: string): Session {
    const session = sessions.get(id)
    if (!session || session.exited || session.expiresAt <= Date.now()) {
        if (session) void forget(session)
        throw new AgySignInError('expired', 'This Google sign-in has expired: start it again')
    }
    return session
}

function waitForExit(session: Session): Promise<number | null> {
    if (session.exited) return Promise.resolve(session.exitCode)
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(null), CODE_TIMEOUT_MS)
        session.child.once('exit', code => {
            clearTimeout(timer)
            resolve(code)
        })
    })
}

const sameEmail = (a: string | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase()

// One Google account per connection: a second sign-in of the same account would share its limits.
async function assertAccountFree(email: string, except: string | undefined): Promise<void> {
    if (!email) return
    const taken = (await listConnections()).find(connection => connection.id !== except && connection.config.provider === 'antigravity' && sameEmail(connection.env[AGY_EMAIL_KEY], email))
    if (taken) throw new AgySignInError('account_already_connected', `This Google account is already connected here (${taken.config.name})`)
}

// The sign-in's folder becomes the connection's: the CLI's token, settings and cache move with it.
async function adoptHome(session: Session, connectionId: string): Promise<void> {
    const target = agyHomeDir(connectionId)
    await rm(target, { recursive: true, force: true })
    await rename(session.home, target)
    await lockAgyTokenFile(target)
}

export type AgySignInFinish = { code: string; connectionId?: string; name?: string }

export async function finishAgySignIn(signInId: string, { code, connectionId, name }: AgySignInFinish): Promise<LoadedConnection> {
    const session = liveSession(signInId)
    if (session.submitting) throw new AgySignInError('busy', 'This code is already being checked')
    const value = code.trim()
    if (!value || value.length > ANTIGRAVITY_CODE_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) throw new AgySignInError('code_refused', 'That is not a Google sign-in code')
    // Before any wait: a second send of the same code (a paste and a click) is turned away, not run twice.
    session.submitting = true
    try {
        if (connectionId) {
            const existing = await getConnection(connectionId)
            if (existing.config.provider !== 'antigravity') throw new AgySignInError('not_antigravity', 'This connection is not a Google AI plan')
        }
        session.child.stdin?.write(`${value}\n`)
        const exitCode = await waitForExit(session)
        const account = exitCode === 0 ? await readAgyAccount(session.home) : null
        if (!account) {
            await forget(session)
            throw new AgySignInError('code_refused', 'Google did not accept this code')
        }
        await assertAccountFree(account.email, connectionId).catch(async error => {
            await forget(session)
            throw error
        })
        const keys = { [AGY_REFRESH_KEY]: account.refreshToken, ...(account.email ? { [AGY_EMAIL_KEY]: account.email } : {}) }
        clearTimeout(session.timer)
        sessions.delete(session.id)
        if (connectionId) {
            await runAgyHomeReplaced(connectionId)
            await adoptHome(session, connectionId)
            await updateConnectionKeys(connectionId, { set: keys, remove: [] })
            return getConnection(connectionId)
        }
        // The folder is in place before the connection shows: nothing starts the CLI on a home about to be replaced.
        const id = newId()
        await mkdir(connectionDir(id), { recursive: true, mode: 0o700 })
        try {
            await adoptHome(session, id)
            return await createConnection({ name: name ?? PROVIDER_LABELS.antigravity, provider: 'antigravity', models: DEFAULT_CONNECTION_MODELS.antigravity, extraModels: [], keys }, id)
        } catch (error) {
            await rm(connectionDir(id), { recursive: true, force: true }).catch(() => {})
            throw error
        }
    } finally {
        session.submitting = false
        if (sessions.get(session.id) === session && session.exited) void forget(session)
    }
}

export async function cancelAgySignIn(signInId: string): Promise<void> {
    const session = sessions.get(signInId)
    if (session) await forget(session)
}

// The engine stops: no sign-in outlives it, and their folders hold half a sign-in.
export async function closeAgySignIns(): Promise<void> {
    await Promise.all([...sessions.values()].map(forget))
}

// What a sign-in left behind when the engine went down in the middle of it.
export async function clearAbandonedAgySignIns(): Promise<void> {
    await rm(resolve(agySignInDir('x'), '..'), { recursive: true, force: true }).catch(() => {})
}
