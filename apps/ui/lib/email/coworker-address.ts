import 'server-only'

import { randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { slugify } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { isUnknownSenderPolicy, type CoworkerEmailSettings } from '@/lib/email/coworker-senders'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type AgentUpdate = Database['public']['Tables']['agents']['Update']

const UNIQUE_VIOLATION = '23505'
const BASE_MAX_LENGTH = 40
const SUFFIX_LENGTH = 4
// No 0/o, 1/l/i: a suffix read aloud or copied by hand stays the same.
const SUFFIX_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const ALLOCATION_ATTEMPTS = 5

// The domain every coworker's address is on. Unset, the feature is off: no address is shown nor
// written, and nothing is received or sent. Read at each call, like the other switches of the mailer.
export function coworkerEmailDomain(): string | null {
    const domain = process.env.COWORKER_EMAIL_DOMAIN?.trim().toLowerCase()
    return domain || null
}

type AddressedAgent = { kind: Database['public']['Enums']['agent_kind']; handle: string | null; name: string }

// `nora.k7f2`: who it is, then a few letters nobody guesses.
function localPartOf(agent: AddressedAgent): string {
    const base = agent.kind === 'foreman' ? 'chief' : slugify(agent.handle ?? agent.name, { maxLength: BASE_MAX_LENGTH }) || 'coworker'
    const suffix = Array.from({ length: SUFFIX_LENGTH }, () => SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)]).join('')
    return `${base}.${suffix}`
}

export function coworkerAddress(localPart: string, domain: string): string {
    return `${localPart}@${domain}`
}

// The part before the @ of an address on the domain, else null.
export function localPartOnDomain(address: string, domain: string): string | null {
    const lower = address.trim().toLowerCase()
    const at = lower.lastIndexOf('@')
    if (at <= 0 || lower.slice(at + 1) !== domain) return null
    return lower.slice(0, at)
}

const SETTINGS_COLUMNS = ['kind', 'handle', 'name', 'email_local_part', 'email_allowed_senders', 'email_unknown_senders'] as const

// A coworker's address, given the first time it is asked for and kept through a rename. Null when
// the feature is off or the coworker is gone.
export async function ensureCoworkerAddress(supabase: Client, agentRowId: string): Promise<CoworkerEmailSettings | null> {
    const domain = coworkerEmailDomain()
    if (!domain) return null
    const { data: agent, error } = await selectMaybeSingle(supabase, 'agents', SETTINGS_COLUMNS, { id: agentRowId })
    if (error) throw new Error(`Failed to read the email address of coworker ${agentRowId}: ${error.message}`)
    if (!agent) return null
    const settings = (localPart: string): CoworkerEmailSettings => ({
        address: coworkerAddress(localPart, domain),
        allowedSenders: agent.email_allowed_senders,
        unknownSenders: isUnknownSenderPolicy(agent.email_unknown_senders) ? agent.email_unknown_senders : 'ask',
    })
    if (agent.email_local_part) return settings(agent.email_local_part)

    for (let attempt = 0; attempt < ALLOCATION_ATTEMPTS; attempt++) {
        const localPart = localPartOf(agent)
        // Only a coworker without one gets it: two first reads racing keep the first one's.
        const { data: written, error: writeError } = await supabase.from('agents').update<AgentUpdate>({ email_local_part: localPart }).eq('id', agentRowId).is('email_local_part', null).select('email_local_part').maybeSingle()
        if (written?.email_local_part) return settings(written.email_local_part)
        if (writeError && writeError.code !== UNIQUE_VIOLATION) throw new Error(`Failed to write the email address of coworker ${agentRowId}: ${writeError.message}`)
        if (!writeError) {
            const { data: raced } = await selectMaybeSingle(supabase, 'agents', ['email_local_part'] as const, { id: agentRowId })
            if (raced?.email_local_part) return settings(raced.email_local_part)
            return null
        }
    }
    throw new Error(`No free email address found for coworker ${agentRowId}`)
}
