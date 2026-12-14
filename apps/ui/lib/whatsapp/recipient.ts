import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { countryOfE164 } from '@/lib/phone/normalize'
import { reachableChannels } from '@/lib/phone/reach'
import type { WhatsAppCategory } from './templates'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type UserPhoneUpdate = Database['public']['Tables']['user_phones']['Update']

export type WhatsAppRefusal = 'no_phone' | 'unverified' | 'no_consent' | 'opted_out' | 'unreachable' | 'unsupported_country' | 'marketing_paused'
export type WhatsAppRecipient = { ok: true; phone: string } | { ok: false; reason: WhatsAppRefusal }

export const RECIPIENT_COLUMNS = ['phone', 'verified_at', 'contact_consent_at', 'whatsapp_opted_out_at', 'whatsapp_unreachable_at'] as const

// Both flags describe a number, and the row keeps them when its owner verifies another one. A flag
// older than the verification was earned by the previous number.
function standsFor(flaggedAt: string | null, verifiedAt: string): boolean {
    return !!flaggedAt && new Date(flaggedAt) >= new Date(verifiedAt)
}

// The last gate before a message is built: a number Rerun may write to is one its owner proved, on
// which they agreed to be contacted, which has since neither said stop nor turned out dead, and
// whose country WhatsApp can reach at all for this kind of message.
export async function loadWhatsAppRecipient(supabase: SupabaseClient<Database>, userId: string, category: WhatsAppCategory): Promise<WhatsAppRecipient> {
    const { data } = await selectMaybeSingle(supabase, 'user_phones', RECIPIENT_COLUMNS, { user_id: userId })
    return whatsappRecipientOf(data, category)
}

export type WhatsAppRecipientRow = { phone: string | null; verified_at: string | null; contact_consent_at: string | null; whatsapp_opted_out_at: string | null; whatsapp_unreachable_at: string | null }

// The same rules on a row already read: the email sweep reads every candidate's at once.
export function whatsappRecipientOf(data: WhatsAppRecipientRow | null, category: WhatsAppCategory): WhatsAppRecipient {
    if (!data?.phone) return { ok: false, reason: 'no_phone' }
    if (!data.verified_at) return { ok: false, reason: 'unverified' }
    if (!data.contact_consent_at) return { ok: false, reason: 'no_consent' }
    if (standsFor(data.whatsapp_opted_out_at, data.verified_at)) return { ok: false, reason: 'opted_out' }
    if (standsFor(data.whatsapp_unreachable_at, data.verified_at)) return { ok: false, reason: 'unreachable' }
    const country = countryOfE164(data.phone)
    if (!reachableChannels(country, 'rerun').includes('whatsapp')) return { ok: false, reason: 'unsupported_country' }
    if (category === 'marketing' && !reachableChannels(country, 'rerun_marketing').includes('whatsapp')) return { ok: false, reason: 'marketing_paused' }
    return { ok: true, phone: data.phone }
}

async function flag(supabase: SupabaseClient<Database>, phone: string, update: UserPhoneUpdate): Promise<boolean> {
    const { error } = await supabase.from('user_phones').update<UserPhoneUpdate>(update).eq('phone', phone)
    if (error) console.error('[whatsapp] failed to flag a number', error.message)
    return !error
}

export function setWhatsAppOptOut(supabase: SupabaseClient<Database>, phone: string, optedOutAt: string | null): Promise<boolean> {
    return flag(supabase, phone, { whatsapp_opted_out_at: optedOutAt })
}

export function markWhatsAppUnreachable(supabase: SupabaseClient<Database>, phone: string, at: string): Promise<boolean> {
    return flag(supabase, phone, { whatsapp_unreachable_at: at })
}

// Someone who answers a message is in a conversation with Clément in the Bird inbox: the sequence
// leaves them be from then on.
export function markWhatsAppReplied(supabase: SupabaseClient<Database>, phone: string, at: string): Promise<boolean> {
    return flag(supabase, phone, { whatsapp_replied_at: at })
}
