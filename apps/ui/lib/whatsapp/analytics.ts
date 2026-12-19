// No 'server-only', like the rest of this folder: the trial sweep reports from Trigger.dev.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AnalyticsEventMap } from '@rerun/analytics'
import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import type { Database } from '@/app/api/database.types'
import { accountEmail } from '@/lib/auth/account-email'
import type { WhatsAppMessage } from './templates'

type Client = SupabaseClient<Database>
type WhatsAppEvent = 'whatsapp_message_sent' | 'whatsapp_message_status'

export type WhatsAppMessageReport = {
    userId: string
    workspaceId: number | null
    message: Pick<WhatsAppMessage, 'key' | 'category' | 'language'>
    status: AnalyticsEventMap['whatsapp_message_sent']['status']
    reason?: string
    // One seed is one event: a refusal met again on every tick of a sweep lands once in PostHog,
    // which merges events sharing their uuid, distinct_id and timestamp.
    seed?: string
    at?: Date
}

export type WhatsAppStatusReport = {
    userId: string
    workspaceId: number | null
    messageId: string
    templateKey: string
    status: AnalyticsEventMap['whatsapp_message_status']['status']
    at: Date
    errorCode?: string | null
    metaErrorCode?: string | null
}

// Best effort, like every reporter: analytics never fails the send or the webhook it reports.
async function captureForUser<E extends WhatsAppEvent>(supabase: Client, userId: string, event: E, properties: AnalyticsEventMap[E], options: { uuid?: string; timestamp?: Date }): Promise<void> {
    try {
        const email = await accountEmail(supabase, userId)
        if (email) await captureServer(email, event, properties, options)
    } catch (err) {
        console.warn(`[whatsapp] could not report ${event}`, err)
    }
}

export function reportWhatsAppMessage(supabase: Client, report: WhatsAppMessageReport): Promise<void> {
    return captureForUser(
        supabase,
        report.userId,
        'whatsapp_message_sent',
        {
            template_key: report.message.key,
            category: report.message.category,
            language: report.message.language,
            status: report.status,
            ...(report.reason && { reason: report.reason }),
            ...(report.workspaceId !== null && { workspace_id: report.workspaceId }),
        },
        { uuid: report.seed ? deterministicUuid(`whatsapp_message_sent:${report.seed}`) : undefined, timestamp: report.at },
    )
}

// Bird retries a delivery it got no 2xx for, so the same status of the same message is one event.
export function reportWhatsAppStatus(supabase: Client, report: WhatsAppStatusReport): Promise<void> {
    return captureForUser(
        supabase,
        report.userId,
        'whatsapp_message_status',
        {
            template_key: report.templateKey,
            status: report.status,
            ...(report.errorCode && { error_code: report.errorCode }),
            ...(report.metaErrorCode && { meta_error_code: report.metaErrorCode }),
            ...(report.workspaceId !== null && { workspace_id: report.workspaceId }),
        },
        { uuid: deterministicUuid(`whatsapp_message_status:${report.messageId}:${report.status}`), timestamp: report.at },
    )
}
