import { MCP_TOOLS_KEPT, urlHost, type ConnectionProblem, type McpToolSummary } from '@rerun/contracts'

// What happens right after something is connected: the key is read, the server dialed and its tools
// listed. Only a test that passes shows "Connected". Shared by the hub, which runs it, and the forms,
// which draw its steps.

export const CONNECTION_STEPS = ['key', 'server', 'tools'] as const
export type ConnectionStep = (typeof CONNECTION_STEPS)[number]

export type { ConnectionProblem }

// `tools`: what the servers listed, absent when an engine older than the list answered.
export type ConnectionTest = { outcome: 'passed'; host: string | null; toolCount: number; tools?: McpToolSummary[] } | { outcome: 'outage'; host: string | null }

export const PROBLEM_STEP: Record<ConnectionProblem, ConnectionStep> = {
    masked: 'key',
    unreachable: 'server',
    outage: 'server',
    blocked: 'server',
    rejected: 'tools',
    forbidden: 'tools',
    failed: 'tools',
}

// A key copied from a page that masks it ("••••abcd", "sk-…xyz"). fetch cannot put a character past
// 255 in a header ("Cannot convert argument to a ByteString"), so no real key holds one.
export function looksMasked(value: string): boolean {
    return /[^\u0000-ÿ]/.test(value)
}


type ProbedServer = { name: string; status: 'connected' | 'needs_auth' | 'error'; toolCount: number; tools?: McpToolSummary[]; error?: string }

const UNREACHABLE = /fetch failed|ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|CERT_|certificate|\b404\b|\b405\b/i
// Busy (408, 429) or down (any 5xx, Cloudflare's 520 to 530 included): nothing there is about the key.
const OUTAGE = /no answer within|ETIMEDOUT|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT|\b(408|429|5\d\d)\b/
// Cloudflare's bot challenge: a 403 with a "Just a moment..." page that only a browser can get past.
// Rerun's machines get it from servers that answer a laptop normally (intermak.net, Finary). Only the
// challenge's own markers: Cloudflare puts its `challenge-platform/scripts/jsd` script on ordinary pages too.
const CLOUDFLARE_CHALLENGE = /Just a moment\.\.\.|challenge-platform\/h\/|cf_chl_/i

// `custom`: the person typed the address, so one nobody answers at is theirs to fix. A catalog app's
// address is Rerun's: nobody answering there is the provider's outage, never the key.
export function problemOf(server: ProbedServer, custom: boolean): ConnectionProblem | null {
    if (server.status === 'connected') return null
    if (server.status === 'needs_auth') return 'rejected'
    const error = server.error ?? ''
    if (/ByteString/.test(error)) return 'masked'
    if (CLOUDFLARE_CHALLENGE.test(error)) return 'blocked'
    if (/\b401\b|unauthor/i.test(error)) return 'rejected'
    if (/\b403\b|forbidden/i.test(error)) return 'forbidden'
    if (OUTAGE.test(error)) return 'outage'
    if (UNREACHABLE.test(error)) return custom ? 'unreachable' : 'outage'
    return 'failed'
}

export type ConnectionVerdict = ConnectionTest | { outcome: 'refused'; problem: Exclude<ConnectionProblem, 'outage'>; host: string | null; error?: string }

// Several servers behind one connection: the first that fails decides, a refusal before an outage.
export function judgeConnection(probed: ProbedServer[], urls: Record<string, string | undefined>, custom: boolean): ConnectionVerdict {
    const failures = probed.map(server => ({ server, problem: problemOf(server, custom) })).filter(entry => entry.problem !== null)
    const refused = failures.find(entry => entry.problem !== 'outage')
    if (refused) return { outcome: 'refused', problem: refused.problem as Exclude<ConnectionProblem, 'outage'>, host: urlHost(urls[refused.server.name]), ...(refused.server.error ? { error: refused.server.error } : {}) }
    const firstHost = urlHost(urls[probed[0]?.name ?? ''])
    if (failures.length > 0) return { outcome: 'outage', host: urlHost(urls[failures[0]!.server.name]) }
    const listed = probed.some(server => server.tools)
    const tools = probed.flatMap(server => server.tools ?? []).slice(0, MCP_TOOLS_KEPT)
    return { outcome: 'passed', host: firstHost, toolCount: probed.reduce((sum, server) => sum + server.toolCount, 0), ...(listed ? { tools } : {}) }
}

// The codes of the `errors` namespace a refused test comes back with, and the step each one stops at.
export const PROBLEM_ERROR_CODE = {
    masked: 'serviceKeyMasked',
    rejected: 'serviceKeyRejected',
    forbidden: 'serviceKeyForbidden',
    unreachable: 'serviceUnreachable',
    blocked: 'serviceBlocked',
    failed: 'serviceConnectionFailed',
} as const satisfies Record<Exclude<ConnectionProblem, 'outage'>, string>

export function problemOfErrorCode(code: string | undefined): Exclude<ConnectionProblem, 'outage'> | null {
    const entry = Object.entries(PROBLEM_ERROR_CODE).find(([, value]) => value === code)
    return entry ? (entry[0] as Exclude<ConnectionProblem, 'outage'>) : null
}
