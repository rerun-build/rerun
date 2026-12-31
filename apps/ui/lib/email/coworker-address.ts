import 'server-only'

import { randomInt } from 'node:crypto'
import { verifiedWorkspaceCoworkerDomain } from '@rerun/cloud/coworker-domain.server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agentAddress, isAllowedLocalPart, isCoworkerMailLevel, isWhiteLabel, localPartFromName, settledLocalPart, slugify, typedLocalPart, type CoworkerAddressCheck } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { workspaceBrand } from '@/lib/brand/workspace'
import { isUnknownSenderPolicy, type CoworkerEmailSettings } from '@/lib/email/coworker-senders'
import { MARKETING_FROM, NEWSLETTER_FROM, REPLY_TO, TRANSACTIONAL_FROM } from '@/lib/email/client'
import { addressOf, coworkerEmailDomain, sharedOrganizationEmailDomain } from '@/lib/email/sender'
import { AppError } from '@/lib/i18n/action-error'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type AgentUpdate = Database['public']['Tables']['agents']['Update']
type RetiredAddressInsert = Database['public']['Tables']['retired_coworker_addresses']['Insert']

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

// The addresses among these that a coworker of this workspace cannot be given: another coworker's, one a
// deleted coworker of another workspace had, or one replaced by a new address anywhere.
async function takenLocalParts(supabase: Client, workspaceId: number, localParts: string[]): Promise<Set<string>> {
    const [given, retired] = await Promise.all([
        selectMany(supabase, 'agents', ['email_local_part'] as const, { email_local_part: localParts }),
        selectMany(supabase, 'retired_coworker_addresses', ['local_part', 'workspace_id', 'replaced'] as const, { local_part: localParts }),
    ])
    const error = given.error ?? retired.error
    if (error) throw new Error(`Failed to read the taken coworker addresses: ${error.message}`)
    return new Set([...(given.data ?? []).flatMap(row => (row.email_local_part ? [row.email_local_part] : [])), ...(retired.data ?? []).filter(row => row.workspace_id !== workspaceId || row.replaced).map(row => row.local_part)])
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

const SETTINGS_COLUMNS = ['workspace_id', 'kind', 'handle', 'name', 'email_local_part', 'email_sender_name', 'email_allowed_senders', 'email_unknown_senders', 'email_level'] as const

type SettingsRow = Pick<Database['public']['Tables']['agents']['Row'], 'email_sender_name' | 'email_allowed_senders' | 'email_unknown_senders' | 'email_level'>

function mailRulesOf(agent: SettingsRow): Omit<CoworkerEmailSettings, 'address'> {
    return {
        senderName: agent.email_sender_name,
        allowedSenders: agent.email_allowed_senders,
        unknownSenders: isUnknownSenderPolicy(agent.email_unknown_senders) ? agent.email_unknown_senders : 'ask',
        level: isCoworkerMailLevel(agent.email_level) ? agent.email_level : 'open',
    }
}

type ListedEmailSettings = Omit<CoworkerEmailSettings, 'address'> & { rowId: string; agentId: string; name: string; disabled: boolean; address: string | null }

// The settings of every coworker of a workspace, the Chief of Staff first, as they are: one that has no
// address yet is not given one by being listed. Null when the workspace gives its coworkers none.
export async function listWorkspaceEmailSettings(supabase: Client, workspaceId: number): Promise<ListedEmailSettings[] | null> {
    const domain = await coworkerEmailDomainOf(workspaceId)
    if (!domain) return null
    const { data, error } = await selectAll(supabase, 'agents', ['id', 'created_at', 'disabled_at', ...SETTINGS_COLUMNS] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    if (error) throw new Error(`Failed to read the email settings of workspace ${workspaceId}: ${error.message}`)
    return [...data]
        .sort((a, b) => Number(b.kind === 'foreman') - Number(a.kind === 'foreman'))
        .map(agent => ({ rowId: agent.id, agentId: agentAddress(agent), name: agent.name, disabled: agent.disabled_at !== null, address: agent.email_local_part ? coworkerAddress(agent.email_local_part, domain) : null, ...mailRulesOf(agent) }))
}

// A coworker's address, given the first time it is asked for and kept through a rename. Null when
// the feature is off or the coworker is gone.
export async function ensureCoworkerAddress(supabase: Client, agentRowId: string): Promise<CoworkerEmailSettings | null> {
    if (!coworkerEmailDomain()) return null
    const { data: agent, error } = await selectMaybeSingle(supabase, 'agents', SETTINGS_COLUMNS, { id: agentRowId })
    if (error) throw new Error(`Failed to read the email address of coworker ${agentRowId}: ${error.message}`)
    if (!agent) return null
    const domain = await coworkerEmailDomainOf(agent.workspace_id)
    if (!domain) return null
    const settings = (localPart: string): CoworkerEmailSettings => ({ address: coworkerAddress(localPart, domain), ...mailRulesOf(agent) })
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

// A fresh address in place of the one the coworker has, drawn like the Chief of Staff's: the old one
// reaches nobody from then on, and is never given again. Null when the coworker has no
// address to replace.
export async function renewCoworkerAddress(supabase: Client, agentRowId: string): Promise<CoworkerEmailSettings | null> {
    const { data: agent, error } = await selectMaybeSingle(supabase, 'agents', SETTINGS_COLUMNS, { id: agentRowId })
    if (error) throw new Error(`Failed to read the email address of coworker ${agentRowId}: ${error.message}`)
    if (!agent?.email_local_part) return null
    const previous = agent.email_local_part

    for (let attempt = 0; attempt < ALLOCATION_ATTEMPTS; attempt++) {
        const localPart = localPartOf(agent)
        if (!isGivableLocalPart(localPart) || (await takenLocalParts(supabase, agent.workspace_id, [localPart])).has(localPart)) continue
        // Only over the address read above: a second click racing this one keeps the first's.
        const { data: written, error: writeError } = await supabase.from('agents').update<AgentUpdate>({ email_local_part: localPart }).eq('id', agentRowId).eq('email_local_part', previous).select('email_local_part').maybeSingle()
        if (writeError && !isAddressTaken(writeError)) throw new Error(`Failed to write the new email address of coworker ${agentRowId}: ${writeError.message}`)
        if (writeError) continue
        if (written?.email_local_part) {
            const { error: retireError } = await supabase.from('retired_coworker_addresses').upsert<RetiredAddressInsert>({ local_part: previous, workspace_id: agent.workspace_id, replaced: true, retired_at: new Date().toISOString() }, { onConflict: 'local_part' })
            if (retireError) throw new Error(`Failed to retire the old email address of coworker ${agentRowId}: ${retireError.message}`)
        }
        return ensureCoworkerAddress(supabase, agentRowId)
    }
    throw new Error(`No free email address found for coworker ${agentRowId}`)
}

// Whether the workspace's admin left mail on for its coworkers, the Chief of Staff included.
export async function workspaceReceivesMail(supabase: Client, workspaceId: number): Promise<boolean> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspaces', ['coworker_mail_enabled'] as const, { id: workspaceId })
    if (error) throw new Error(`Failed to read whether workspace ${workspaceId} receives mail: ${error.message}`)
    return data?.coworker_mail_enabled ?? true
}
