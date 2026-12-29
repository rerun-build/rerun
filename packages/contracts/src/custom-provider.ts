import { z } from 'zod'
import { CONNECTION_TOKEN_KEY, discoveredModelSchema } from './connection.js'

// What compaction budgets against when neither the endpoint nor its owner said how large a model's
// window is. Without one, compaction has no threshold and a session grows until the server refuses it.
export const CUSTOM_DEFAULT_CONTEXT_WINDOW = 128_000

// The servers people run most, so the form only asks for what the preset cannot know. `local` ones
// listen on the owner's machine: a cloud box cannot reach them, so only a self-hosted build offers them.
export const CUSTOM_PRESETS = [
    { id: 'ollama', label: 'Ollama', baseUrl: 'http://localhost:11434/v1', keyRequired: false, local: true },
    { id: 'lmstudio', label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', keyRequired: false, local: true },
    { id: 'vllm', label: 'vLLM', baseUrl: 'http://localhost:8000/v1', keyRequired: false, local: true },
    { id: 'litellm', label: 'LiteLLM', baseUrl: 'http://localhost:4000/v1', keyRequired: true, local: true },
    { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyRequired: true, local: false },
    { id: 'together', label: 'Together', baseUrl: 'https://api.together.xyz/v1', keyRequired: true, local: false },
    { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyRequired: true, local: false },
    { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', keyRequired: true, local: false },
] as const
export type CustomPreset = (typeof CUSTOM_PRESETS)[number]

// Headers sent with every request to a custom endpoint, for a server behind a gate that wants more
// than a bearer key (Cloudflare Access asks for `CF-Access-Client-Id` and `CF-Access-Client-Secret`).
// Each one is a secret of the connection's own, stored under `CUSTOM_HEADER_<name as typed>`: the
// names can be listed back, the values never leave the box.
export const CUSTOM_HEADER_KEY_PREFIX = 'CUSTOM_HEADER_'
export const MAX_CUSTOM_HEADERS = 20

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/
// fetch sends a header value as bytes, one per character: past Latin-1 (a pasted `’`) or a control
// character, the request fails before it leaves.
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/
// The key field already carries `Authorization`, the rest are the request's own framing, and fetch
// refuses `Keep-Alive`, `Upgrade` and `Expect` outright.
const RESERVED_HEADERS = new Set(['authorization', 'host', 'content-type', 'content-length', 'connection', 'transfer-encoding', 'keep-alive', 'upgrade', 'expect'])

export type CustomHeaderProblem = 'invalid' | 'reserved' | 'duplicate' | 'tooMany' | 'emptyValue' | 'invalidValue'

// What the probe says in `detail` when Cloudflare Access sent the request to its sign-in page.
export const CLOUDFLARE_ACCESS_DETAIL = '403 Cloudflare Access'

export function customHeaderKey(name: string): string {
    return `${CUSTOM_HEADER_KEY_PREFIX}${name.trim()}`
}

export function isCustomHeaderKey(key: string): boolean {
    return key.startsWith(CUSTOM_HEADER_KEY_PREFIX) && key.length > CUSTOM_HEADER_KEY_PREFIX.length
}

export function customHeaderNames(keys: Iterable<string>): string[] {
    return [...keys].filter(isCustomHeaderKey).map(key => key.slice(CUSTOM_HEADER_KEY_PREFIX.length)).sort((a, b) => a.localeCompare(b))
}

export function customHeadersOf(env: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(env)) if (isCustomHeaderKey(key) && value) headers[key.slice(CUSTOM_HEADER_KEY_PREFIX.length)] = value
    return headers
}

// The secrets a custom endpoint is created with: its key, left out when the server takes none, and its headers.
export function customEndpointKeys(apiKey: string | undefined, headers: Record<string, string>): Record<string, string> {
    return {
        ...(apiKey ? { [CONNECTION_TOKEN_KEY.custom]: apiKey } : {}),
        ...Object.fromEntries(Object.entries(headers).map(([name, value]) => [customHeaderKey(name), value])),
    }
}

export function customHeaderProblem(name: string): 'invalid' | 'reserved' | null {
    const trimmed = name.trim()
    if (!HEADER_NAME.test(trimmed)) return 'invalid'
    return RESERVED_HEADERS.has(trimmed.toLowerCase()) ? 'reserved' : null
}

export function customHeaderValueProblem(value: string): 'invalidValue' | null {
    return HEADER_VALUE.test(value.trim()) ? null : 'invalidValue'
}

// What is wrong with a set of headers about to be sent or stored, with the header it is about. The
// lines of a form come as pairs, so that two lines of the same name are not merged before they are seen.
export function customHeadersProblem(headers: Record<string, string> | [string, string][]): { problem: CustomHeaderProblem; header: string } | null {
    const pairs = Array.isArray(headers) ? headers : Object.entries(headers)
    if (pairs.length > MAX_CUSTOM_HEADERS) return { problem: 'tooMany', header: pairs[MAX_CUSTOM_HEADERS]?.[0] ?? '' }
    const seen = new Set<string>()
    for (const [name, value] of pairs) {
        const problem = customHeaderProblem(name)
        if (problem) return { problem, header: name }
        const folded = name.trim().toLowerCase()
        if (seen.has(folded)) return { problem: 'duplicate', header: name }
        seen.add(folded)
        if (!value.trim()) return { problem: 'emptyValue', header: name }
        const valueProblem = customHeaderValueProblem(value)
        if (valueProblem) return { problem: valueProblem, header: name }
    }
    return null
}

export const customHeadersSchema = z.record(z.string(), z.string()).superRefine((headers, ctx) => {
    const found = customHeadersProblem(headers)
    if (found) ctx.addIssue({ code: 'custom', message: `Header ${JSON.stringify(found.header)}: ${found.problem}` })
})

// `model` is for a server that does not list its models: the probe then asks it for one token of
// that model instead.
export const customProbeInputSchema = z.object({
    baseUrl: z.url(),
    apiKey: z.string().trim().optional(),
    model: z.string().trim().min(1).optional(),
    headers: customHeadersSchema.optional(),
})
export type CustomProbeInput = z.infer<typeof customProbeInputSchema>

// `baseUrl` is the address that answered, which is not always the one typed: the probe also tries the
// Docker host for `localhost`, `https` for an `http` address, and `/v1` when it was left out.
export const customProbeProblemSchema = z.enum(['unreachable', 'unauthorized', 'not_listed', 'model_refused'])

export const customProbeResultSchema = z.object({
    baseUrl: z.string(),
    models: z.array(discoveredModelSchema),
    problem: customProbeProblemSchema.nullable(),
    detail: z.string().nullable(),
})
export type CustomProbeResult = z.infer<typeof customProbeResultSchema>

// The HTTP status a probe's refusal starts with (`403 Forbidden`), which the messages repeat.
export function probeRefusalStatus(detail: string | null): string {
    return /^\d{3}/.exec(detail ?? '')?.[0] ?? '403'
}
