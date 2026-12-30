import { DAY_MS, HEALTH_DAYS_KEPT, type HealthDataView } from '@rerun/contracts'

import { ApiError, type Caller } from '@/api/client'
import { sendHealthDays } from '@/api/health'
import { supabase } from '@/auth/supabase'
import { putHub } from '@/data/hub-store'
import { deviceTimeZone } from '@/lib/time'

import { lastDays } from './days'
import { healthReader } from './reader'
import { forgetSharedHere, healthDeviceId, markRefused, markSynced, readSharedHere, type SharedHere } from './shared-here'

// A watch hands its night over hours later: the days before the last sync are sent again.
const DAYS_SENT_AGAIN = 3
// The phone says so at each step while the app is open.
const DUE_AFTER_MS = 15 * 60_000
// The hub also says "not a member" when it fails to read the membership: one refusal proves nothing.
const GONE_AFTER_MS = DAY_MS

export const healthKey = (workspaceId: number) => `health:${workspaceId}`

const daysToSend = ({ syncedAt }: SharedHere, now: number) => (syncedAt ? Math.min(HEALTH_DAYS_KEPT, Math.floor((now - Date.parse(syncedAt)) / DAY_MS) + DAYS_SENT_AGAIN) : HEALTH_DAYS_KEPT)

const running = new Map<number, Promise<HealthDataView | null>>()

async function noteRefusal(caller: Caller, userId: string, { refusedAt }: SharedHere, now: number): Promise<void> {
    if (!refusedAt) await markRefused(userId, caller.workspaceId, new Date(now).toISOString())
    else if (now - Date.parse(refusedAt) > GONE_AFTER_MS) await forgetSharedHere(userId, caller.workspaceId)
}

async function sync(caller: Caller, userId: string): Promise<HealthDataView | null> {
    const shared = (await readSharedHere(userId))[caller.workspaceId]
    if (!healthReader || !shared) return null
    const now = Date.now()
    const [deviceId, days] = await Promise.all([healthDeviceId(), healthReader.readDays(shared.kinds, lastDays(daysToSend(shared, now)))])
    const view = await sendHealthDays(caller, { deviceId, timezone: deviceTimeZone() ?? 'UTC', days }).catch(async error => {
        if (error instanceof ApiError && error.status === 403 && error.code === 'notMember') await noteRefusal(caller, userId, shared, now)
        throw error
    })
    // Stopped from elsewhere, or another phone took over: this one has nothing left to send.
    if (view.sharing?.deviceId === deviceId) await markSynced(userId, caller.workspaceId, new Date(now).toISOString())
    else await forgetSharedHere(userId, caller.workspaceId)
    putHub(healthKey(caller.workspaceId), view)
    return view
}

export function syncHealth(caller: Caller, userId: string): Promise<HealthDataView | null> {
    const current = running.get(caller.workspaceId)
    if (current) return current
    const next = sync(caller, userId).finally(() => running.delete(caller.workspaceId))
    running.set(caller.workspaceId, next)
    return next
}

// Before what is shared changes: days read for the choice before must not count as sent for the new one.
export async function healthSyncSettled(workspaceId: number): Promise<void> {
    await running.get(workspaceId)?.catch(() => null)
}

// Every workspace this phone shares with, the app open or closed.
export async function syncDueHealth(): Promise<void> {
    if (!healthReader) return
    const { data } = await supabase.auth.getSession()
    if (!data.session) return
    const { access_token: accessToken, user } = data.session
    const due = Object.entries(await readSharedHere(user.id)).filter(([, { syncedAt }]) => !syncedAt || Date.now() - Date.parse(syncedAt) > DUE_AFTER_MS)
    const results = await Promise.allSettled(due.map(([workspaceId]) => syncHealth({ accessToken, workspaceId: Number(workspaceId) }, user.id)))
    for (const result of results) if (result.status === 'rejected') console.warn('[health] not synced, tried again later', result.reason)
}
