import { createHash } from 'node:crypto'
import { isRecord } from '@rerun/contracts'
import { parseJsonOr } from '../../lib/json.js'

export type CacheWriteSplit = { fiveMinutes: number | null; hour: number | null }

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

// Anthropic splits what it wrote by TTL in `cache_creation`: the raw usage the AI SDK keeps, from the
// API and from the Claude CLI alike, and the usage the Anthropic provider also puts in its metadata.
// OpenRouter and the hub only count the whole.
export function cacheWriteSplit(usage: { raw?: unknown } | undefined, providerMetadata: unknown): CacheWriteSplit {
    const anthropicUsage = isRecord(providerMetadata) && isRecord(providerMetadata.anthropic) ? providerMetadata.anthropic.usage : undefined
    const creation = [usage?.raw, anthropicUsage].map(raw => (isRecord(raw) ? raw.cache_creation : undefined)).find(isRecord)
    if (!creation) return { fiveMinutes: null, hour: null }
    return { fiveMinutes: count(creation.ephemeral_5m_input_tokens), hour: count(creation.ephemeral_1h_input_tokens) }
}

type Piece = { label: string; hash: string }

// The markers that say where to cache, and the key that routes a request to a cache, move from one step
// to the next without changing what the provider caches.
const CACHE_ROUTING_KEYS = new Set(['cache_control', 'cacheControl', 'providerOptions', 'prompt_cache_key', 'promptCacheKey'])

function fingerprint(value: unknown): string {
    const text = JSON.stringify(value ?? null, (key, inner: unknown) => (CACHE_ROUTING_KEYS.has(key) ? undefined : inner))
    return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

/**
 * The request a step sent, cut into the pieces a provider caches in turn: the model, the tools and what
 * picks among them, the reasoning asked, every system block, then every message. The Anthropic format
 * carries its system apart, the OpenAI chat format as its first messages: both read the same.
 */
export function prefixPiecesOf(body: unknown): Piece[] {
    const request = typeof body === 'string' ? parseJsonOr(body, undefined) : body
    if (!isRecord(request)) return []
    const pieces: { label: string; value: unknown }[] = [{ label: 'model', value: request.model }]
    for (const label of ['tools', 'tool_choice', 'thinking', 'reasoning', 'reasoning_effort'] as const) if (request[label] !== undefined) pieces.push({ label, value: request[label] })
    const system = Array.isArray(request.system) ? request.system : request.system !== undefined ? [request.system] : []
    let systemBlocks = 0
    for (const block of system) pieces.push({ label: `system:${systemBlocks++}`, value: block })
    let messages = 0
    for (const message of Array.isArray(request.messages) ? request.messages : []) {
        const isSystem = isRecord(message) && (message.role === 'system' || message.role === 'developer')
        pieces.push(isSystem ? { label: `system:${systemBlocks++}`, value: message } : { label: `message:${messages++}`, value: message })
    }
    return pieces.map(({ label, value }) => ({ label, hash: fingerprint(value) }))
}

type PrefixState = { pieces: Piece[]; inputTokens: number }

// A provider caches nothing under about a thousand tokens (two thousand on Haiku), and reads a little
// less than the whole of what the step before it sent: the tokens of a moved marker, a rounding to blocks.
const SMALLEST_CACHED_PROMPT = 2_048
const EXPECTED_READ_SHARE = 0.8

/**
 * Why a step read less of the cache than the step before it had left there: the first piece of its
 * request that differs, or `unchanged` when every piece is the same and the provider dropped the cache
 * itself (its TTL ran out, it was evicted, the request reached another server). Null when the read was
 * what the step before it allowed.
 */
export function prefixBreakOf(previous: PrefixState | undefined, pieces: Piece[], cachedInputTokens: number | undefined): string | null {
    // A provider that does not count what it read from its cache says nothing about it.
    if (!previous || previous.inputTokens < SMALLEST_CACHED_PROMPT || pieces.length === 0 || cachedInputTokens === undefined) return null
    if (cachedInputTokens >= previous.inputTokens * EXPECTED_READ_SHARE) return null
    const changed = previous.pieces.findIndex((piece, i) => pieces[i]?.label !== piece.label || pieces[i]?.hash !== piece.hash)
    if (changed === -1) return 'unchanged'
    return pieces[changed]?.label ?? previous.pieces[changed]!.label
}

// The last request of each conversation, kept from one step to the next. A restart forgets them: the
// first step after it records no break.
const MAX_SESSIONS = 1_000
const lastRequests = new Map<string, PrefixState>()

/**
 * Records the request of a step against the one before it in the same conversation, and says what broke
 * the cached prefix if anything did. A request that cannot be read (a CLI builds its own) breaks the
 * chain: the step after it has nothing to be compared with.
 */
export function notePrefix(conversation: string, body: unknown, usage: { inputTokens?: number; cachedInputTokens?: number } | undefined, { keep = true } = {}): string | null {
    const pieces = prefixPiecesOf(body)
    const previous = lastRequests.get(conversation)
    if (!keep) return prefixBreakOf(previous, pieces, usage?.cachedInputTokens)
    lastRequests.delete(conversation)
    if (pieces.length === 0) return null
    const broken = prefixBreakOf(previous, pieces, usage?.cachedInputTokens)
    lastRequests.set(conversation, { pieces, inputTokens: usage?.inputTokens ?? 0 })
    if (lastRequests.size > MAX_SESSIONS) lastRequests.delete(lastRequests.keys().next().value!)
    return broken
}
