import 'server-only'

import { randomInt } from 'node:crypto'
import { verifiedWorkspaceCoworkerDomain } from '@rerun/cloud/coworker-domain.server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isAllowedLocalPart, isWhiteLabel, localPartFromName, settledLocalPart, slugify, typedLocalPart, type CoworkerAddressCheck } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { workspaceBrand } from '@/lib/brand/workspace'
import { isUnknownSenderPolicy, type CoworkerEmailSettings } from '@/lib/email/coworker-senders'
import { MARKETING_FROM, NEWSLETTER_FROM, REPLY_TO, TRANSACTIONAL_FROM } from '@/lib/email/client'
import { addressOf, coworkerEmailDomain, sharedOrganizationEmailDomain } from '@/lib/email/sender'
import { AppError } from '@/lib/i18n/action-error'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type AgentUpdate = Database['public']['Tables']['agents']['Update']

const UNIQUE_VIOLATION = '23505'
const ADDRESS_INDEX = 'agents_email_local_part_key'
const SUFFIX_LENGTH = 4
// No 0/o, 1/l/i: a suffix read aloud or copied by hand stays the same.
const SUFFIX_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const ALLOCATION_ATTEMPTS = 5

// An organization's clients never read Rerun's name: its coworkers are on its own domain, else on the
// one its emails share, else have no address. Any other workspace's are on the domain it verified for
// them, else on the shared one.
export async function coworkerEmailDomainOf(workspaceId: number): Promise<string | null> {
    const domain = coworkerEmailDomain()
    if (!domain) return null
    const brand = await workspaceBrand(workspaceId)
    if (!isWhiteLabel(brand)) return (await verifiedWorkspaceCoworkerDomain(workspaceId)) ?? domain
    return brand.coworkerEmailDomain ?? sharedOrganizationEmailDomain()
}

// Where a mail to a coworker is taken without asking whose it is: the domains every workspace's
// addresses were ever given on. An organization's or a workspace's own domain reaches its own
// workspaces only.
export function sharedCoworkerEmailDomains(): string[] {
    return [coworkerEmailDomain(), sharedOrganizationEmailDomain()].filter(domain => domain !== null)
}

type AddressedAgent = { kind: Database['public']['Enums']['agent_kind']; handle: string | null; name: string }

function drawnSuffix(): string {
    return Array.from({ length: SUFFIX_LENGTH }, () => SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)]).join('')
}

// `nora.k7f2`: who it is, then a few letters nobody guesses. What a coworker gets when nobody picked
// its address (a template, a copy, the Chief of Staff).
function localPartOf(agent: AddressedAgent): string {
    const base = agent.kind === 'foreman' ? 'chief' : localPartFromName(agent.handle ?? agent.name)
    return `${base}.${drawnSuffix()}`
}

const SUGGESTION_COUNT = 3
const NUMBERED_SUGGESTIONS = [2, 3, 4, 5]

// The mailboxes Rerun's own mail leaves from or is answered at: an organization's mail leaves from the
// same local part on the shared domain its coworkers' addresses are on too.
function platformSenderLocalParts(): Set<string> {
    const senders = [TRANSACTIONAL_FROM, MARKETING_FROM, NEWSLETTER_FROM, REPLY_TO].filter(sender => sender !== undefined)
    return new Set(senders.map(sender => splitAddress(addressOf(sender))?.localPart).filter(localPart => localPart !== undefined))
}

function isGivableLocalPart(localPart: string): boolean {
    return isAllowedLocalPart(localPart) && !platformSenderLocalParts().has(localPart)
}

// The addresses among these that a coworker of this workspace cannot be given: another coworker's, or
// one a deleted coworker of another workspace had.
async function takenLocalParts(supabase: Client, workspaceId: number, localParts: string[]): Promise<Set<string>> {
    const [given, retired] = await Promise.all([
        selectMany(supabase, 'agents', ['email_local_part'] as const, { email_local_part: localParts }),
        selectMany(supabase, 'retired_coworker_addresses', ['local_part', 'workspace_id'] as const, { local_part: localParts }),
    ])
    const error = given.error ?? retired.error
    if (error) throw new Error(`Failed to read the taken coworker addresses: ${error.message}`)
    return new Set([...(given.data ?? []).flatMap(row => (row.email_local_part ? [row.email_local_part] : [])), ...(retired.data ?? []).filter(row => row.workspace_id !== workspaceId).map(row => row.local_part)])
}

// Whether a coworker of this workspace may be given this address now, and else up to three that are
// free: numbered, then after its Box, then with letters nobody took. Addresses are unique across every
// domain, as a mail is matched to its coworker by the part before the `@`.
export async function coworkerAddressAvailability(supabase: Client, localPart: string, { workspaceId, boxName }: { workspaceId: number; boxName?: string | null }): Promise<CoworkerAddressCheck> {
    // Suggestions start from what was asked, made storable: a capital or a space typed past the app.
    const base = settledLocalPart(typedLocalPart(localPart).slice(0, 40)) || 'coworker'
    const box = boxName ? slugify(boxName, { maxLength: 20 }) : ''
    const numbered = NUMBERED_SUGGESTIONS.map(n => `${base}-${n}`).filter(isGivableLocalPart)
    const others = [...(box && box !== base ? [`${base}.${box}`] : []), `${base}.${drawnSuffix()}`].filter(isGivableLocalPart)
    const asked = isGivableLocalPart(localPart) ? [localPart] : []
    const taken = await takenLocalParts(supabase, workspaceId, [...asked, ...numbered, ...others])
    const available = asked.length > 0 && !taken.has(localPart)
    if (available) return { available, suggestions: [] }
    const free = (candidates: string[]) => candidates.filter(candidate => !taken.has(candidate))
    return { available, suggestions: [...free(numbered).slice(0, 1), ...free(others)].slice(0, SUGGESTION_COUNT) }
}

// The address picked when the coworker was created, refused before it exists when it cannot be given.
// Null when the install sends no mail: the coworker is made without one.
export async function pickedCoworkerAddress(supabase: Client, workspaceId: number, localPart: string | undefined): Promise<string | null> {
    if (!localPart || !(await coworkerEmailDomainOf(workspaceId))) return null
    if (!isGivableLocalPart(localPart)) throw new AppError('coworkerAddressInvalid')
    if (!(await coworkerAddressAvailability(supabase, localPart, { workspaceId })).available) throw new AppError('coworkerAddressTaken')
    return localPart
}

// Another coworker took the address between the check and the insert.
export function isAddressTaken(error: { code?: string; message?: string } | null): boolean {
    return error?.code === UNIQUE_VIOLATION && Boolean(error.message?.includes(ADDRESS_INDEX))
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
