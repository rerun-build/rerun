import 'server-only'

import { randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isWhiteLabel, slugify } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { workspaceBrand } from '@/lib/brand/workspace'
import { isUnknownSenderPolicy, type CoworkerEmailSettings } from '@/lib/email/coworker-senders'
import { coworkerEmailDomain, sharedOrganizationEmailDomain } from '@/lib/email/sender'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type AgentUpdate = Database['public']['Tables']['agents']['Update']

const UNIQUE_VIOLATION = '23505'
const BASE_MAX_LENGTH = 40
const SUFFIX_LENGTH = 4
// No 0/o, 1/l/i: a suffix read aloud or copied by hand stays the same.
const SUFFIX_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const ALLOCATION_ATTEMPTS = 5

// An organization's clients never read Rerun's name: its coworkers are on its own domain, else on the
// one its emails share, else have no address.
export async function coworkerEmailDomainOf(workspaceId: number): Promise<string | null> {
    const domain = coworkerEmailDomain()
    if (!domain) return null
    const brand = await workspaceBrand(workspaceId)
    if (!isWhiteLabel(brand)) return domain
    return brand.coworkerEmailDomain ?? sharedOrganizationEmailDomain()
}

// Where a mail to a coworker is taken without asking whose it is: the domains every workspace's
// addresses were ever given on. An organization's own domain reaches its workspaces only.
export function sharedCoworkerEmailDomains(): string[] {
    return [coworkerEmailDomain(), sharedOrganizationEmailDomain()].filter(domain => domain !== null)
}

type AddressedAgent = { kind: Database['public']['Enums']['agent_kind']; handle: string | null; name: string }

// `nora.k7f2`: who it is, then a few letters nobody guesses.
function localPartOf(agent: AddressedAgent): string {
    const base = agent.kind === 'foreman' ? 'chief' : slugify(agent.handle ?? agent.name, { maxLength: BASE_MAX_LENGTH }) || 'coworker'
    const suffix = Array.from({ length: SUFFIX_LENGTH }, () => SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)]).join('')
    return `${base}.${suffix}`
}

function coworkerAddress(localPart: string, domain: string): string {
    return `${localPart}@${domain}`
}

// An address as its two parts, in lowercase. Null for what is not one.
export function splitAddress(address: string): { localPart: string; domain: string } | null {
    const lower = address.trim().toLowerCase()
    const at = lower.lastIndexOf('@')
    if (at <= 0 || at === lower.length - 1) return null
    return { localPart: lower.slice(0, at), domain: lower.slice(at + 1) }
}

const SETTINGS_COLUMNS = ['workspace_id', 'kind', 'handle', 'name', 'email_local_part', 'email_sender_name', 'email_allowed_senders', 'email_unknown_senders'] as const

// A coworker's address, given the first time it is asked for and kept through a rename. Null when
// the feature is off or the coworker is gone.
export async function ensureCoworkerAddress(supabase: Client, agentRowId: string): Promise<CoworkerEmailSettings | null> {
    if (!coworkerEmailDomain()) return null
    const { data: agent, error } = await selectMaybeSingle(supabase, 'agents', SETTINGS_COLUMNS, { id: agentRowId })
    if (error) throw new Error(`Failed to read the email address of coworker ${agentRowId}: ${error.message}`)
    if (!agent) return null
    const domain = await coworkerEmailDomainOf(agent.workspace_id)
    if (!domain) return null
    const settings = (localPart: string): CoworkerEmailSettings => ({
        address: coworkerAddress(localPart, domain),
        senderName: agent.email_sender_name,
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
