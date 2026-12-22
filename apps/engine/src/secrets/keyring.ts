import { readFileSync } from 'node:fs'
import { engineDataKeyringSchema, type EngineSecretsHealth, type EngineSecretsState } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubRead } from '../runtime/hub-fetch.js'
import { SealedSecretError, sealedKeyId, secretFileKind, type DataKey } from './seal.js'
import { listSecretFiles } from './paths.js'

// The keys that open what this engine keeps sealed, handed by the hub at boot and held in memory only:
// never on the disk the sealed files sit on. `plain` holds no key and has nothing sealed, `ready` holds
// the key, `locked` has something sealed and no key that opens it.
export type KeyReason = 'no-hub' | 'no-key' | 'unlinked' | 'refused' | 'unreachable' | 'unknown-key'

let keys: DataKey[] = []
let reason: KeyReason | null = null
let callerMatches: boolean | null = null
let sealed: { count: number; keyIds: Set<string> } | null = null
const unlockListeners: Array<() => void | Promise<void>> = []

export const dataKeys = (): DataKey[] => keys

export const holdsDataKey = (): boolean => keys.length > 0

// Every sealed file of the data-dir and the keys they were sealed under, read off their first bytes.
// Counted again whenever the keyring changes: nothing else seals a file behind the engine's back.
export function scanSealedFiles(): { count: number; keyIds: Set<string> } {
    const keyIds = new Set<string>()
    let count = 0
    for (const path of listSecretFiles()) {
        let content: string
        try {
            content = readFileSync(path, 'utf8')
        } catch {
            continue
        }
        const id = sealedKeyId(content, secretFileKind(path))
        if (id === null) continue
        count += 1
        keyIds.add(id)
    }
    sealed = { count, keyIds }
    return sealed
}

const sealedOnDisk = () => sealed ?? scanSealedFiles()

export function secretsState(): EngineSecretsState {
    const { count, keyIds } = sealedOnDisk()
    const known = new Set(keys.map(key => key.id))
    if ([...keyIds].some(id => !known.has(id))) return 'locked'
    if (keys.length) return 'ready'
    return count ? 'locked' : 'plain'
}

export function secretsHealth(): EngineSecretsHealth {
    const state = secretsState()
    const unknownKey = state === 'locked' && keys.length > 0
    return { state, sealedFiles: sealedOnDisk().count, callerMatches, reason: unknownKey ? 'unknown-key' : state === 'ready' ? null : reason }
}

// At the head of every path that hands out a secret: with the keyring locked, a route answers 503
// `secrets_locked` rather than run a coworker without its keys, or on another connection than its own.
export function assertSecretsOpen(): void {
    if (secretsState() === 'locked') throw new SealedSecretError()
}

// Run once, as the keyring goes from `locked` to open: what the boot held back.
export function onSecretsUnlocked(listener: () => void | Promise<void>): void {
    unlockListeners.push(listener)
}

const keyListeners: Array<() => unknown> = []

async function runListener(listener: () => unknown, label: string): Promise<void> {
    try {
        await listener()
    } catch (err) {
        logger.error({ err }, label)
    }
}

// Run at once when the engine already holds a key, and again each time the app hands one: what has to
// be sealed with it.
export async function whenDataKeysHeld(listener: () => unknown): Promise<void> {
    keyListeners.push(listener)
    if (holdsDataKey()) await runListener(listener, 'a step run with the data key failed')
}

async function setKeys(next: DataKey[]): Promise<void> {
    const wasLocked = secretsState() === 'locked'
    keys = next
    scanSealedFiles()
    if (keys.length) for (const listener of keyListeners) await runListener(listener, 'a step run with the data key failed')
    if (!wasLocked || secretsState() === 'locked') return
    logger.info('sealed credentials opened: running what the boot held back')
    for (const listener of unlockListeners.splice(0)) await runListener(listener, 'a step held back until the credentials opened failed')
}

// One ask. The hub's answer is a secret: neither it nor the keys are ever logged.
export async function fetchDataKeys(timeoutMs: number): Promise<boolean> {
    let answer: { value: { ok: boolean; status: number; keyring: unknown } } | null
    try {
        answer = await hubRead(HUB_ROUTES.engineDataKey, { cache: 'no-store' }, { timeoutMs }, async res => {
            if (!res.ok) {
                await res.body?.cancel().catch(() => {})
                return { ok: false, status: res.status, keyring: null }
            }
            return { ok: true, status: res.status, keyring: await res.json().catch(() => null) }
        })
    } catch (err) {
        reason = 'unreachable'
        logger.warn({ err: err instanceof Error ? err.name : 'error' }, 'data key: the app did not answer')
        return false
    }
    if (!answer) {
        reason = 'no-hub'
        return false
    }
    const { ok, status, keyring } = answer.value
    if (status === 401) reason = 'unlinked'
    else if (status === 403) reason = 'refused'
    // A hub from before sealed secrets has no such route: it keeps nothing sealed for this engine.
    else if (status === 404) reason = 'no-key'
    else if (!ok) reason = 'unreachable'
    if (!ok) {
        if (status === 403) logger.error('data key: the app refused this engine its key')
        return false
    }
    const parsed = engineDataKeyringSchema.safeParse(keyring)
    if (!parsed.success) {
        reason = 'unreachable'
        return false
    }
    callerMatches = parsed.data.callerMatches
    if (!parsed.data.keys.length) {
        reason = 'no-key'
        return false
    }
    reason = null
    await setKeys(parsed.data.keys.map(entry => ({ id: entry.id, key: Buffer.from(entry.key, 'base64') })))
    return true
}

const LOCKED_RETRY_MS = [5_000, 10_000, 20_000, 40_000, 60_000]
const PLAIN_RETRY_MS = 60_000
const RETRY_TIMEOUT_MS = 10_000

// Until the hub hands a key: a locked engine asks often, then every minute; a plain one every minute.
// This is what opens a box of the pool linked to a workspace after it started, and a server that
// paired after it started. Stops once a key is held: a rotation reaches the engine at its next start.
export function keepAskingForDataKeys(): () => void {
    let attempt = 0
    let timer: NodeJS.Timeout | null = null
    let stopped = false
    const schedule = () => {
        if (stopped || holdsDataKey()) return
        const delay = secretsState() === 'locked' ? LOCKED_RETRY_MS[Math.min(attempt, LOCKED_RETRY_MS.length - 1)] : PLAIN_RETRY_MS
        attempt += 1
        timer = setTimeout(() => {
            void fetchDataKeys(RETRY_TIMEOUT_MS)
                .catch(err => logger.warn({ err }, 'data key: ask failed'))
                .finally(schedule)
        }, delay)
        timer.unref()
    }
    schedule()
    return () => {
        stopped = true
        if (timer) clearTimeout(timer)
    }
}

export function resetKeyringForTests(): void {
    keys = []
    reason = null
    callerMatches = null
    sealed = null
    unlockListeners.splice(0)
    keyListeners.splice(0)
}

export function setDataKeysForTests(next: DataKey[]): Promise<void> {
    return setKeys(next)
}
