import { z } from 'zod'

import { slugify } from './slug.js'

export const COWORKER_LOCAL_PART_MAX = 63
const NAME_BASE_MAX = 40

// The check of `agents_email_local_part_format`: a letter or a digit first, then letters, digits,
// dots and dashes.
const LOCAL_PART_PATTERN = /^[a-z0-9][a-z0-9.-]{0,62}$/

// Mailboxes a mail server, a registrar or a reader takes for the domain's own (RFC 2142), and names a
// reader would take for Rerun's: never a coworker's, whatever its domain.
const RESERVED_LOCAL_PARTS = new Set(['postmaster', 'hostmaster', 'webmaster', 'abuse', 'admin', 'administrator', 'root', 'security', 'noreply', 'no-reply', 'mailer-daemon', 'billing', 'support', 'help', 'rerun', 'team', 'staff'])

// The address a coworker's name gives before it is typed in.
export function localPartFromName(name: string): string {
    return slugify(name, { maxLength: NAME_BASE_MAX }) || 'coworker'
}

// What a keystroke leaves in the field: only what may be stored, the trailing dot or dash kept so the
// next letter can follow it.
export function typedLocalPart(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9.-]+/g, '-')
        .replace(/[.-]{2,}/g, match => match[0])
        .replace(/^[.-]+/, '')
        .slice(0, COWORKER_LOCAL_PART_MAX)
}

export function settledLocalPart(localPart: string): string {
    return localPart.replace(/[.-]+$/, '')
}

// Whether a coworker may be given this address: the stored format, not a reserved name, not ending
// on a dot or a dash.
export function isAllowedLocalPart(localPart: string): boolean {
    return LOCAL_PART_PATTERN.test(localPart) && settledLocalPart(localPart) === localPart && !RESERVED_LOCAL_PARTS.has(localPart)
}

// Asked while a new coworker's address is typed: without `localPart`, only the domain it would be on.
// `spaceId` is the Box picked, which names one of the addresses offered when it is taken.
export const coworkerAddressQuerySchema = z.object({
    localPart: z.string().trim().max(COWORKER_LOCAL_PART_MAX).optional(),
    spaceId: z.string().uuid().optional(),
})

// `domain` is null when the install sends no mail: no address is asked.
export const coworkerAddressAvailabilitySchema = z.object({
    domain: z.string().nullable(),
    available: z.boolean(),
    suggestions: z.array(z.string()),
})
export type CoworkerAddressAvailability = z.infer<typeof coworkerAddressAvailabilitySchema>

// What the New coworker field shows while an address is typed, on the web and in the app. The check is
// asked once the typing pauses, and again a moment later when it could not be made.
export const COWORKER_ADDRESS_CHECK_DELAY_MS = 350
export const COWORKER_ADDRESS_RETRY_MS = 3000
export type CoworkerAddressCheck = Omit<CoworkerAddressAvailability, 'domain'>
// Null when the address could not be checked.
export type CheckCoworkerAddress = (localPart: string) => Promise<CoworkerAddressCheck | null>
// `idle`: nothing typed. `failed`: the check did not answer; Create waits rather than failing once the
// coworker is half made.
export type CoworkerAddressStatus = { status: 'idle' } | { status: 'checking' } | { status: 'available' } | { status: 'taken'; suggestions: string[] } | { status: 'failed' }

export function coworkerAddressStatusOf(check: CoworkerAddressCheck | null): CoworkerAddressStatus {
    if (!check) return { status: 'failed' }
    return check.available ? { status: 'available' } : { status: 'taken', suggestions: check.suggestions }
}
