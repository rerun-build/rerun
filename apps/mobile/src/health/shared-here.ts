import { HEALTH_KINDS, type HealthKind } from '@rerun/contracts'
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'

import { KEYCHAIN } from '@/auth/secure-storage'

// What this phone shares, per workspace of the person signed in: read with the app closed, where no
// screen says what was chosen. Signing out keeps it, and nothing leaves until they are back.
// `refusedAt`: since when the workspace answers that the person is not a member.
export type SharedHere = { kinds: HealthKind[]; syncedAt: string | null; refusedAt?: string }
type SharedByWorkspace = Record<string, SharedHere>

const DEVICE_KEY = 'rerun.health.device'
const sharedKey = (userId: string) => `rerun.health.${userId}`

let deviceId: Promise<string> | null = null

async function readDeviceId(): Promise<string> {
    const known = await SecureStore.getItemAsync(DEVICE_KEY)
    if (known) return known
    const made = randomUUID()
    await SecureStore.setItemAsync(DEVICE_KEY, made, KEYCHAIN)
    return made
}

export function healthDeviceId(): Promise<string> {
    deviceId ??= readDeviceId().catch(error => {
        deviceId = null
        throw error
    })
    return deviceId
}

export async function readSharedHere(userId: string): Promise<SharedByWorkspace> {
    const raw = await SecureStore.getItemAsync(sharedKey(userId))
    if (!raw) return {}
    try {
        return JSON.parse(raw) as SharedByWorkspace
    } catch {
        return {}
    }
}

// One write at a time: two workspaces may be read again together.
let writing: Promise<unknown> = Promise.resolve()

function change(userId: string, next: (shared: SharedByWorkspace) => SharedByWorkspace): Promise<void> {
    const write = writing.then(async () => SecureStore.setItemAsync(sharedKey(userId), JSON.stringify(next(await readSharedHere(userId))), KEYCHAIN))
    writing = write.catch(() => {})
    return write
}

export const keepSharedHere = (userId: string, workspaceId: number, kinds: readonly HealthKind[]) => change(userId, shared => ({ ...shared, [workspaceId]: { kinds: HEALTH_KINDS.filter(kind => kinds.includes(kind)), syncedAt: null } }))

// Sharing may have stopped while the days were on their way: it stays stopped.
export const markSynced = (userId: string, workspaceId: number, syncedAt: string) => change(userId, shared => (shared[workspaceId] ? { ...shared, [workspaceId]: { ...shared[workspaceId], syncedAt, refusedAt: undefined } } : shared))

export const markRefused = (userId: string, workspaceId: number, refusedAt: string) => change(userId, shared => (shared[workspaceId] ? { ...shared, [workspaceId]: { ...shared[workspaceId], refusedAt } } : shared))

export const forgetSharedHere = (userId: string, workspaceId: number) => change(userId, ({ [workspaceId]: _stopped, ...others }) => others)
