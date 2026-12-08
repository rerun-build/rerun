import type { Database } from '@/app/api/database.types'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi } from '@rerun/contracts'

type DeviceTokenInsert = Database['public']['Tables']['device_tokens']['Insert']
type DeviceTokenUpdate = Database['public']['Tables']['device_tokens']['Update']

export const dynamic = 'force-dynamic'

// Registered on every launch: Expo can rotate the token, and `last_seen_at` tells a quiet device from
// a gone one. A token names one phone, so it belongs to the account that just registered it from that
// phone, whoever held it before: a sign-out that never reached the hub must not silence the next
// account for weeks (RER-675). A leaked token could only make its phone ring for someone else and stop
// ringing for its owner; the pushes still reach that phone, never the caller. Clearing `revoked_at`
// covers a reinstall handing back a token Expo had reported dead. The builds that call this route
// predate turning push on one workspace at a time (`/me/devices/push`): their phone rings for every
// workspace of the account, as it always did.
export const POST = apiRoute(mobileApi.registerDevice, { auth: 'user' }, async ({ ctx, body }) => {
    const { error } = await createServiceRoleClient()
        .from('device_tokens')
        .upsert<DeviceTokenInsert>({ user_id: ctx.user.id, token: body.token, platform: body.platform, app_version: body.appVersion ?? null, last_seen_at: new Date().toISOString(), revoked_at: null, workspace_ids: null }, { onConflict: 'token' })
    if (error) throw new Error(`Failed to register the device: ${error.message}`)
})

// Sign-out. Revoked rather than deleted, so the token coming back after a reinstall is the same device.
export const DELETE = apiRoute(mobileApi.unregisterDevice, { auth: 'user' }, async ({ ctx, body }) => {
    const { error } = await createServiceRoleClient().from('device_tokens').update<DeviceTokenUpdate>({ revoked_at: new Date().toISOString() }).eq('token', body.token).eq('user_id', ctx.user.id)
    if (error) throw new Error(`Failed to revoke the device: ${error.message}`)
})
