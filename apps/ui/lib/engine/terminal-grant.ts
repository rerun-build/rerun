import { createHmac, randomBytes } from 'crypto'

import { AUDIT_SOURCES, terminalTargetSchema, type TerminalTarget } from '@rerun/contracts'
import { z } from 'zod'

import { secretMatches } from '@/lib/secure-compare'

// Who may open which terminal, signed with a secret only the hub holds: every coworker of a machine can
// read its engine key, and could sign itself a ticket for the terminal of a linked computer with it. The
// engine hands the grant back to have it confirmed (/api/engines/terminal).
export const TERMINAL_GRANT_TTL_MS = 60_000

const claimsSchema = z.object({ workspaceId: z.number(), personId: z.string(), target: terminalTargetSchema, source: z.enum(AUDIT_SOURCES), exp: z.number() })
type TerminalGrant = z.infer<typeof claimsSchema>

// The chief of staff's tokens are signed with the same secret, over their payload alone: the prefix keeps
// one from ever passing for the other.
const signatureOf = (key: string, payload: string): string => createHmac('sha256', key).update(`terminal.${payload}`).digest('base64url')

const secret = (): string | undefined => process.env.FOREMAN_HUB_TOKEN_SECRET || undefined

// Null on a hub that holds no secret: it opens no terminal.
export function mintTerminalGrant(grant: { workspaceId: number; personId: string; target: TerminalTarget; source: TerminalGrant['source'] }, now: number = Date.now()): string | null {
    const key = secret()
    if (!key) return null
    const payload = Buffer.from(JSON.stringify({ ...grant, exp: now + TERMINAL_GRANT_TTL_MS, nonce: randomBytes(16).toString('base64url') })).toString('base64url')
    return `${payload}.${signatureOf(key, payload)}`
}

// A grant opens a terminal within its minute, then vouches for the one it opened for as long as that lasts.
export function readTerminalGrant(raw: string, { opening }: { opening: boolean }, now: number = Date.now()): TerminalGrant | null {
    const key = secret()
    const [payload, signature, ...rest] = raw.split('.')
    if (!key || !payload || !signature || rest.length > 0) return null
    if (!secretMatches(signature, signatureOf(key, payload))) return null
    const claims = claimsSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')))
    if (!claims.success || (opening && claims.data.exp <= now)) return null
    return claims.data
}
