import type { Database } from '@/app/api/database.types'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { mobileApi } from '@rerun/contracts'

type DeviceTokenInsert = Database['public']['Tables']['device_tokens']['Insert']

export const dynamic = 'force-dynamic'

// A phone rings only for the workspaces it was turned on in (RER-840), the one the call is made in at a
// time. Null is every workspace, what the token held before and what an older build still registers:
// turning one off then keeps the others the account belongs to. A token new to this account takes the
// list of the account's last phone (Expo rotated it, the app was reinstalled, a phone was restored), and
// never the list of the account that held it before (RER-675). The account's first phone rings for the
// workspace it is opened in: the app only calls once the phone allows push, and it asks only once per
// phone, so a phone signed in to a second account was left silent for good (RER-1609). A call that only
// refreshes a token of the account leaves its list alone: a toggle sent at the same moment must not be undone.
export const POST = apiRoute(mobileApi.syncDevicePush, { auth: 'member' }, async ({ ctx, body }) => {
    const supabase = createServiceRoleClient()
    const workspaceId = ctx.workspace.id
    const { data: device, error: readError } = await selectMaybeSingle(supabase, 'device_tokens', ['user_id', 'workspace_ids'] as const, { token: body.token })
    if (readError) throw new Error(`Failed to read the device: ${readError.message}`)
    const owned = device?.user_id === ctx.userId
    const current = owned ? device.workspace_ids : await lastPhoneWorkspaceIds(ctx.userId, body.token, workspaceId)

    const workspaceIds = await scopeAfter(current, workspaceId, body.push, ctx.userId)
    const keepsList = owned && body.push === undefined
    const { error } = await supabase
        .from('device_tokens')
        .upsert<DeviceTokenInsert>({ user_id: ctx.userId, token: body.token, platform: body.platform, app_version: body.appVersion ?? null, last_seen_at: new Date().toISOString(), revoked_at: null, ...(keepsList ? {} : { workspace_ids: workspaceIds }) }, { onConflict: 'token' })
    if (error) throw new Error(`Failed to register the device: ${error.message}`)
    return { on: workspaceIds === null || workspaceIds.includes(workspaceId) }
})

async function lastPhoneWorkspaceIds(userId: string, token: string, workspaceId: number): Promise<number[] | null> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'device_tokens', ['workspace_ids'] as const, { user_id: userId, revoked_at: { isNull: true }, platform: ['ios', 'android'], token: { neq: token } }, { column: 'last_seen_at', ascending: false }, 1)
    if (error) throw new Error(`Failed to read the phones of the account: ${error.message}`)
    return data?.[0] ? data[0].workspace_ids : [workspaceId]
}

async function scopeAfter(current: number[] | null, workspaceId: number, push: boolean | undefined, userId: string): Promise<number[] | null> {
    if (push === undefined) return current
    if (push) return current === null || current.includes(workspaceId) ? current : [...current, workspaceId]
    const from = current ?? (await memberWorkspaceIds(userId))
    return from.filter(id => id !== workspaceId)
}

async function memberWorkspaceIds(userId: string): Promise<number[]> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'workspace_members', ['workspace_id'] as const, { user_id: userId })
    if (error) throw new Error(`Failed to read the workspaces of the account: ${error.message}`)
    return (data ?? []).map(member => member.workspace_id)
}
