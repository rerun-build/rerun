import type { Database } from '@/app/api/database.types'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { mobileApi } from '@rerun/contracts'

type DeviceTokenInsert = Database['public']['Tables']['device_tokens']['Insert']
type DeviceTokenUpdate = Database['public']['Tables']['device_tokens']['Update']

// The first iOS build signed by the Apple team the app was transferred to. Updating to it loses the
// keychain, and with it the installation Expo names a phone by: the same iPhone comes back with a new
// token while the one it had still rings, twice for each notification (RER-1898).
const FIRST_IOS_BUILD_AFTER_TRANSFER = 89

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
    // Read before the upsert: a read that fails leaves the token new, and the next launch tries again.
    const replacedId = !owned && body.platform === 'ios' && (buildOf(body.appVersion) ?? 0) >= FIRST_IOS_BUILD_AFTER_TRANSFER ? await tokenBeforeTransfer(ctx.userId) : null
    const { error } = await supabase
        .from('device_tokens')
        .upsert<DeviceTokenInsert>({ user_id: ctx.userId, token: body.token, platform: body.platform, app_version: body.appVersion ?? null, last_seen_at: new Date().toISOString(), revoked_at: null, ...(keepsList ? {} : { workspace_ids: workspaceIds }) }, { onConflict: 'token' })
    if (error) throw new Error(`Failed to register the device: ${error.message}`)
    if (replacedId) await silenceToken(replacedId)
    return { on: workspaceIds === null || workspaceIds.includes(workspaceId) }
})

async function lastPhoneWorkspaceIds(userId: string, token: string, workspaceId: number): Promise<number[] | null> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'device_tokens', ['workspace_ids'] as const, { user_id: userId, revoked_at: { isNull: true }, platform: ['ios', 'android'], token: { neq: token } }, { column: 'last_seen_at', ascending: false }, 1)
    if (error) throw new Error(`Failed to read the phones of the account: ${error.message}`)
    return data?.[0] ? data[0].workspace_ids : [workspaceId]
}

// Nothing on the old token says which phone it was, nor on the new one whether the app was updated or
// installed for the first time: the old build seen last is the best guess, and only one goes per new token.
// A second device can thus silence an iPhone that never updated, which rings again as soon as it is opened.
async function tokenBeforeTransfer(userId: string): Promise<string | null> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'device_tokens', ['id', 'app_version'] as const, { user_id: userId, platform: 'ios', revoked_at: { isNull: true } }, { column: 'last_seen_at', ascending: false })
    if (error) throw new Error(`Failed to read the iPhones of the account: ${error.message}`)
    return data?.find(device => (buildOf(device.app_version) ?? Infinity) < FIRST_IOS_BUILD_AFTER_TRANSFER)?.id ?? null
}

// The phone is registered by then: a failure leaves it ringing twice, never unregistered.
async function silenceToken(id: string): Promise<void> {
    const { error } = await createServiceRoleClient().from('device_tokens').update<DeviceTokenUpdate>({ revoked_at: new Date().toISOString() }).eq('id', id)
    if (error) console.error('[push] failed to silence the token an iPhone had before the Apple team transfer', error)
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

// `1.0.6 (95)`, as the app names its version when it registers.
function buildOf(appVersion: string | null | undefined): number | null {
    const build = appVersion?.match(/\((\d+)\)$/)?.[1]
    return build === undefined ? null : Number(build)
}
