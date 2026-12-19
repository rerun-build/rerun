import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { marketingRefusal } from '@/lib/notifications/marketing-audience'
import { reportWhatsAppMessage, type WhatsAppMessageReport } from './analytics'
import { sendWhatsAppTemplate } from './client'
import { loadWhatsAppRecipient } from './recipient'
import { applyWhatsAppFailure, claimWhatsAppMessage, markWhatsAppMessageAccepted, releaseWhatsAppMessage } from './store'
import { whatsappLanguage, type WhatsAppLanguage, type WhatsAppMessage } from './templates'

export type DeliverWhatsAppInput = {
    userId: string
    workspaceId?: number | null
    agentId?: string | null
    // Carries its own language, the one its variables were written in.
    message: WhatsAppMessage
    // Two deliveries under the same key are one message: the second is refused as a duplicate.
    dedupeKey?: string | null
    // When a refusal is reported: the opening of the slot that asked for the message, so that every
    // try of the same slot is one event.
    at?: Date
}

export type DeliverWhatsAppResult = { sent: true; id: string } | { sent: false; reason: string }

// The id of our own row rides on the message, and comes back on every event Bird reports about it.
export const MESSAGE_ID_METADATA = 'message_id'

/**
 * The one way a WhatsApp message leaves Rerun. A `sent` answer means Bird accepted it, nothing
 * more: whether it reached the phone is written on the row later, by the webhook.
 */
export async function deliverWhatsApp(supabase: SupabaseClient<Database>, input: DeliverWhatsAppInput): Promise<DeliverWhatsAppResult> {
    const report = (status: WhatsAppMessageReport['status'], reason: string | undefined, seed: string | undefined, at?: Date) =>
        reportWhatsAppMessage(supabase, { userId: input.userId, workspaceId: input.workspaceId ?? null, message: input.message, status, reason, seed, at })
    // A message refused under a dedupe key is refused once, however many times it is tried.
    const refuse = async (reason: string): Promise<DeliverWhatsAppResult> => {
        await report('refused', reason, input.dedupeKey ? whatsappRefusalSeed(input.dedupeKey) : undefined, input.at)
        return { sent: false, reason }
    }

    const recipient = await loadWhatsAppRecipient(supabase, input.userId, input.message.category)
    if (!recipient.ok) return refuse(recipient.reason)
    if (input.message.category === 'marketing') {
        const refusal = await marketingRefusal(supabase, input.userId, new Date())
        if (refusal) return refuse(refusal)
    }

    const claim = await claimWhatsAppMessage(supabase, {
        userId: input.userId,
        workspaceId: input.workspaceId ?? null,
        agentId: input.agentId ?? null,
        phone: recipient.phone,
        message: input.message,
        language: input.message.language,
        dedupeKey: input.dedupeKey ?? null,
    })
    // A duplicate is a message already on its way, reported as sent by the try that claimed it.
    if (claim.outcome === 'duplicate') return { sent: false, reason: 'duplicate' }
    if (claim.outcome !== 'claimed') return refuse('record_failed')

    const result = await sendWhatsAppTemplate({
        to: recipient.phone,
        slug: input.message.slug,
        language: input.message.language,
        components: input.message.components,
        idempotencyKey: `whatsapp:${claim.id}`,
        tags: [{ name: 'template', value: input.message.key }],
        metadata: { [MESSAGE_ID_METADATA]: claim.id },
    })

    if (result.ok && result.id) {
        await markWhatsAppMessageAccepted(supabase, claim.id, result.id)
        await report('sent', undefined, claim.id)
        return { sent: true, id: claim.id }
    }

    // Nothing left in either case, so the row and its dedupe key are given back for a later try.
    if (result.ok || result.error === 'rate_limited') {
        await releaseWhatsAppMessage(supabase, claim.id)
        return refuse(result.ok ? 'delivery_disabled' : 'rate_limited')
    }

    await applyWhatsAppFailure(supabase, claim.id, { status: 'rejected', at: new Date().toISOString(), code: result.error, metaCode: null, description: result.detail })
    await report('rejected', result.error, claim.id)
    return { sent: false, reason: result.error }
}

export function whatsappRefusalSeed(dedupeKey: string): string {
    return `refused:${dedupeKey}`
}

// The language this person reads Rerun in, narrowed to the ones a WhatsApp template can be written
// in. Each message then keeps it only if its own template is approved in it (`templateLanguage`).
export async function loadWhatsAppLanguage(supabase: SupabaseClient<Database>, userId: string, workspaceId: number | null): Promise<WhatsAppLanguage> {
    return whatsappLanguage(await recipientLocale(supabase, userId, workspaceId))
}
