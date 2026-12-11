import { getAppOrigin } from '@/lib/app-origin'
import { workspaceStableUrl } from '@/lib/brand/workspace'
import { discardReader } from '@/lib/net/discard-body'
import { triggerPath } from './trigger-path'

export const MAX_TRIGGER_BODY_BYTES = 1_048_576

// Content-Length is only the sender's word, so the stream is counted too and dropped as soon as it
// goes past the cap. Null means too large; an unreadable body reads as empty, like req.text() did.
export async function readBodyCapped(req: Request, maxBytes: number): Promise<string | null> {
    if (Number(req.headers.get('content-length') ?? 0) > maxBytes) return null
    if (!req.body) return ''

    const reader = req.body.getReader()
    const decoder = new TextDecoder()
    let total = 0
    let text = ''
    try {
        for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
            total += chunk.value.byteLength
            if (total > maxBytes) break
            text += decoder.decode(chunk.value, { stream: true })
        }
    } catch {
        return ''
    }
    if (total > maxBytes) {
        discardReader(reader)
        return null
    }
    return text + decoder.decode()
}

const MAX_FORWARDED_HEADERS = 64
const MAX_FORWARDED_HEADER_CHARS = 8_192

// What the engine needs of the caller's headers: the signature and delivery id a trigger may be set to
// read. The browser session never belongs to a webhook, so the cookies stay here.
export function forwardedHeaders(headers: Headers): Record<string, string> {
    const kept: Record<string, string> = {}
    let count = 0
    for (const [name, value] of headers) {
        if (name === 'cookie' || value.length > MAX_FORWARDED_HEADER_CHARS) continue
        if (++count > MAX_FORWARDED_HEADERS) break
        kept[name] = value
    }
    return kept
}

// The public URL of a trigger, built server-side. TriggerUrlField builds the same path in the
// browser from window.location.origin instead: the origin the user is looking at is the one they
// should paste into the other service. An organization's is its default address, which a domain of
// its own that comes and goes does not break.
export async function triggerWebhookUrl(agentId: string, workspaceId: number, slug: string, token: string): Promise<string> {
    const origin = (await workspaceStableUrl(workspaceId)) ?? (await getAppOrigin())
    return `${origin}${triggerPath(agentId, workspaceId, slug, token)}`
}
