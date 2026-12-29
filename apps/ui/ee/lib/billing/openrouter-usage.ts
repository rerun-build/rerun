// OpenRouter reports what a call really cost, but only if asked, and only in the last frame of the
// stream. Both Rerun callers need that number: the proxy the boxes speak to
// (app/api/llm/chat/completions) and the foreman, which runs its own streamText on the hub.
// So the asking and the reading live here, as a fetch wrapper the caller hands to its provider.
//
// A call served on our own provider key (BYOK, `is_byok`) is charged twice: `cost` is then only
// OpenRouter's fee, and what the provider billed comes apart in `cost_details.upstream_inference_cost`,
// so the cost handed to the caller is their sum. Any other call is paid off OpenRouter's credit, and
// `upstream_inference_cost` then repeats `cost`: adding it would count the call twice (RER-1845).

import { MICROS_PER_USD } from '@/ee/lib/billing/plans'

export type OpenRouterUsage = { prompt_tokens?: number; completion_tokens?: number; cost?: number; is_byok?: boolean; cost_details?: { upstream_inference_cost?: number | null } | null }

// `billedMicros` turns what a call cost us into what the caller is billed for it. Given, the usage
// handed on carries that billed cost, so a box shows what came off its credit; `onUsage` still gets
// what OpenRouter charged.
type MeteredOptions = { billedMicros?: (costMicros: number) => number }

function readUsage(value: unknown): OpenRouterUsage | null {
    if (!value || typeof value !== 'object') return null
    const usage = (value as { usage?: unknown }).usage
    if (!usage || typeof usage !== 'object') return null
    const u = usage as OpenRouterUsage
    if (typeof u.cost !== 'number') return null
    const upstream = u.cost_details?.upstream_inference_cost
    if (typeof upstream !== 'number') return u
    const servedOnOurKey = u.is_byok ?? upstream !== u.cost
    return servedOnOurKey ? { ...u, cost: u.cost + upstream } : u
}

function withUsageAsked(body: BodyInit | null | undefined): BodyInit | null | undefined {
    if (typeof body !== 'string') return body
    try {
        const parsed = JSON.parse(body) as Record<string, unknown>
        return JSON.stringify({ ...parsed, usage: { include: true } })
    } catch {
        return body
    }
}

// `fetch` already undid the upstream compression, so an answer rebuilt from its text must not
// announce it any more: the caller would try to gunzip plain JSON, and trust a length that was the
// compressed one.
function decodedHeaders(headers: Headers): Headers {
    const decoded = new Headers(headers)
    decoded.delete('content-encoding')
    decoded.delete('content-length')
    return decoded
}

// The frame as the caller reads it: the billed cost in place of ours, the provider's share folded
// into it already, so nothing adds it a second time.
function billedFrame(frame: Record<string, unknown>, usage: OpenRouterUsage, billedMicros: (costMicros: number) => number): Record<string, unknown> {
    const raw = frame.usage as Record<string, unknown>
    const cost = billedMicros(Math.round((usage.cost ?? 0) * MICROS_PER_USD)) / MICROS_PER_USD
    const costDetails = raw.cost_details && typeof raw.cost_details === 'object' ? { cost_details: { ...raw.cost_details, upstream_inference_cost: null } } : {}
    return { ...frame, usage: { ...raw, cost, ...costDetails } }
}

// Passes the response through untouched and calls `onUsage` once, when the stream ends. A
// non-streaming answer is read in one go; anything that is not JSON is left alone. With
// `billedMicros`, only the usage frame changes, and a stream is handed on line by line.
export function meteredFetch(onUsage: (usage: OpenRouterUsage) => void, { billedMicros }: MeteredOptions = {}): typeof globalThis.fetch {
    return async (input, init) => {
        const upstream = await fetch(input as RequestInfo, init ? { ...init, body: withUsageAsked(init.body) } : init)

        const contentType = upstream.headers.get('content-type') ?? ''
        if (!upstream.ok || !upstream.body) return upstream

        if (!contentType.includes('text/event-stream')) {
            let text = await upstream.text()
            try {
                const frame = JSON.parse(text) as Record<string, unknown>
                const usage = readUsage(frame)
                if (usage) {
                    onUsage(usage)
                    if (billedMicros) text = JSON.stringify(billedFrame(frame, usage, billedMicros))
                }
            } catch {}
            return new Response(text, { status: upstream.status, headers: decodedHeaders(upstream.headers) })
        }

        let pending = ''
        let captured: OpenRouterUsage | null = null
        const decoder = new TextDecoder()
        const encoder = new TextEncoder()

        // Only the last frame carries the usage: the deltas before it are not parsed, which on a long
        // answer was most of what this proxy spent its CPU on. Answers the line to hand on.
        const readLine = (line: string): string => {
            if (!line.includes('"usage"')) return line
            const trimmed = line.trim()
            if (!trimmed.startsWith('data:')) return line
            const payload = trimmed.slice(5).trim()
            if (!payload || payload === '[DONE]') return line
            try {
                const frame = JSON.parse(payload) as Record<string, unknown>
                const usage = readUsage(frame)
                if (!usage) return line
                captured = usage
                return billedMicros ? `data: ${JSON.stringify(billedFrame(frame, usage, billedMicros))}${line.endsWith('\r') ? '\r' : ''}` : line
            } catch {
                return line
            }
        }

        const tee = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                if (!billedMicros) controller.enqueue(chunk)
                pending += decoder.decode(chunk, { stream: true })
                const lines = pending.split('\n')
                pending = lines.pop() ?? ''
                const handedOn = lines.map(line => readLine(line))
                if (billedMicros && handedOn.length) controller.enqueue(encoder.encode(`${handedOn.join('\n')}\n`))
            },
            // A last frame sent without its trailing newline is still read.
            flush(controller) {
                const last = readLine(pending + decoder.decode())
                if (billedMicros && last) controller.enqueue(encoder.encode(last))
                if (captured) onUsage(captured)
            },
        })

        return new Response(upstream.body.pipeThrough(tee), { status: upstream.status, headers: upstream.headers })
    }
}
