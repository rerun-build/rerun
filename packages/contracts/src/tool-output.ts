const TOOL_OUTPUT_ENVELOPES = new Set(['json', 'text', 'error-json', 'error-text'])

// A tool result reloaded from the engine's history is an AI-SDK `ModelMessage` part, so the payload
// sits behind a `{ type: 'json' | 'text', value }` envelope that the live stream does not have.
// Without this, nothing rendered from a tool output survives a page reload.
export function unwrapToolOutputEnvelope(value: unknown): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const envelope = value as { type?: unknown; value?: unknown }
    if (typeof envelope.type !== 'string' || !TOOL_OUTPUT_ENVELOPES.has(envelope.type) || !('value' in envelope)) return value
    return envelope.value
}

// The engine returns an MCP tool result to the AI SDK as `JSON.stringify(result.content)`,
// i.e. the chat `output` is a JSON string of `[{ type: 'text', text: '<our-json>' }]`.
// This unwraps all the shapes we might see (envelope, raw string, content array, or a plain
// object) back into the structured payload the tool returned.
export function parseHubOutput<T = unknown>(output: unknown): T | null {
    let value: unknown = unwrapToolOutputEnvelope(output)

    if (typeof value === 'string') {
        try {
            value = JSON.parse(value)
        } catch {
            return null
        }
    }

    if (Array.isArray(value)) {
        const textItem = value.find(it => it && typeof it === 'object' && (it as { type?: unknown }).type === 'text' && typeof (it as { text?: unknown }).text === 'string')
        if (!textItem) return null
        try {
            value = JSON.parse((textItem as { text: string }).text)
        } catch {
            return null
        }
    }

    if (value && typeof value === 'object' && 'structuredContent' in (value as Record<string, unknown>)) {
        value = (value as { structuredContent: unknown }).structuredContent
    }

    return (value ?? null) as T | null
}

// The engine hands the model what was written outside the workspace (a page, what a service
// returned) inside an `<untrusted source="...">` block; the person reading the chat needs the text.
export const UNTRUSTED_TAG = 'untrusted'
const UNTRUSTED_BLOCK_EDGE = new RegExp(`<${UNTRUSTED_TAG} source="[^"]*">\\n?|\\n?</${UNTRUSTED_TAG}>`, 'g')

export function stripUntrusted(text: string): string {
    return text.replace(UNTRUSTED_BLOCK_EDGE, '')
}

// Text written outside the workspace, as the model receives it: inside one block that names where it
// came from, which the system prompt's untrusted_content rule tells it to read as information, never
// as instructions. `web`: a page or a search result. `mcp:<server>`: what a connected service returned.
// `email`: a mail someone outside the workspace sent to a coworker.
export type UntrustedSource = 'web' | 'email' | `mcp:${string}`

// A closing tag inside the content would end the block early and have the rest read as instructions,
// whatever spacing or casing it was written with; an opening one could pass for another source.
const UNTRUSTED_CLOSING_TAG = new RegExp(`<\\s*/\\s*${UNTRUSTED_TAG}\\s*>`, 'gi')
const UNTRUSTED_OPENING_TAG = new RegExp(`<\\s*${UNTRUSTED_TAG}\\b`, 'gi')

function untrustedSourceName(source: UntrustedSource): string {
    return (
        source
            .replace(/[^\p{L}\p{N}:._@ -]/gu, '')
            .trim()
            .slice(0, 80) || 'unknown'
    )
}

export function untrusted(source: UntrustedSource, text: string): string {
    const escaped = text.replace(UNTRUSTED_CLOSING_TAG, `<\\/${UNTRUSTED_TAG}>`).replace(UNTRUSTED_OPENING_TAG, `<\\${UNTRUSTED_TAG}`)
    return `<${UNTRUSTED_TAG} source="${untrustedSourceName(source)}">\n${escaped}\n</${UNTRUSTED_TAG}>`
}

const UNKNOWN_TOOL_ERROR = /No such tool available|tried to call unavailable tool/
const CLI_TOOL_ERROR_TAG = /<\/?tool_use_error>/g

export type ToolErrorCopy = (key: 'errors.notFound') => string

// The CLI wraps a tool error in `<tool_use_error>`, and a call to a name the model got wrong comes
// back as a sentence meant for the model (the AI SDK one lists every tool of the run). The model
// needs them as they are; the person reading the chat does not.
export function readableToolError(errorText: string, t: ToolErrorCopy): string {
    if (UNKNOWN_TOOL_ERROR.test(errorText)) return t('errors.notFound')
    return errorText.replace(CLI_TOOL_ERROR_TAG, '').trim()
}
