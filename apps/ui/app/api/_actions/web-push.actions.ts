'use server'

import type { Database } from '@/app/api/database.types'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { isPushServiceEndpoint, WEB_PUSH_PLATFORM, webPushKeys } from '@/lib/notifications/web-push-config'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getServerSession } from '@/supabase/session/getServerSession'
import { z } from 'zod'

type DeviceTokenInsert = Database['public']['Tables']['device_tokens']['Insert']
type DeviceTokenUpdate = Database['public']['Tables']['device_tokens']['Update']

export type WebPushResult = { ok: true } | ActionFailure

// The endpoint is the push service's address for one browser profile: an https URL a few hundred
// characters long, on a known push service since the hub posts to it. The two keys are the browser's
// base64url P-256 key and auth secret.
const endpointSchema = z.url({ protocol: /^https$/ }).max(2048).refine(isPushServiceEndpoint)
const subscriptionSchema = z.object({
    endpoint: endpointSchema,
    p256dh: z.string().regex(/^[\w-]+=*$/).max(256),
    auth: z.string().regex(/^[\w-]+=*$/).max(64),
})
export type WebPushSubscriptionInput = z.infer<typeof subscriptionSchema>

// The key a browser subscribes with, or null when this hub sends no browser push.
export async function webPushPublicKeyAction(): Promise<string | null> {
    return webPushKeys()?.publicKey ?? null
}

// Saved on every load of the app, so `last_seen_at` tells a living browser from a forgotten one. The
// endpoint only exists inside the browser that made it: whoever is signed in there now receives its
// pushes, the previous account included once it signed in again elsewhere.
export async function saveWebPushSubscriptionAction(input: WebPushSubscriptionInput): Promise<WebPushResult> {
    try {
        const parsed = subscriptionSchema.safeParse(input)
        if (!parsed.success) return failure('generic')
        const { user } = await getServerSession()
        if (!user?.id) return failure('notAuthenticated')

        const { endpoint, p256dh, auth } = parsed.data
        const { error } = await createServiceRoleClient()
            .from('device_tokens')
            .upsert<DeviceTokenInsert>({ user_id: user.id, token: endpoint, platform: WEB_PUSH_PLATFORM, web_push_p256dh: p256dh, web_push_auth: auth, last_seen_at: new Date().toISOString(), revoked_at: null }, { onConflict: 'token' })
        if (error) throw new Error(`Failed to save the browser subscription: ${error.message}`)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// Sign-out: the browser stops ringing for the account that left it.
export async function removeWebPushSubscriptionAction(endpoint: string): Promise<WebPushResult> {
    try {
        const parsed = endpointSchema.safeParse(endpoint)
        if (!parsed.success) return failure('generic')
        const { user } = await getServerSession()
        if (!user?.id) return failure('notAuthenticated')

        const { error } = await createServiceRoleClient().from('device_tokens').update<DeviceTokenUpdate>({ revoked_at: new Date().toISOString() }).eq('token', parsed.data).eq('user_id', user.id)
        if (error) throw new Error(`Failed to revoke the browser subscription: ${error.message}`)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}
