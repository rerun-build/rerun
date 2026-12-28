import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { API_METHODS, readHead, trimEndMatching, type ApiMethod, type VaultApi } from '@rerun/contracts'
import { deadlineSignal } from '../../lib/abort.js'
import { parseJsonOr } from '../../lib/json.js'
import { NonPublicHostError, fetchPublic } from '../../lib/public-fetch.js'
import type { RunContext } from '../../runtime/context.js'
import { attachedVaultItems } from '../../vault/runtime.js'
import type { LoadedVaultItem } from '../../vault/types.js'
import { pageExcerpt } from './page-excerpt.js'

const API_REQUEST_TIMEOUT_MS = 30_000
const MAX_BODY_BYTES = 10 * 1024 * 1024
const MASK = '••••••'
// The headers the engine sets itself, that would carry another identity than the item's, or that ask the
// server for another method than the one allowed.
const RESERVED_HEADER = /^(authorization|cookie|host|content-length|transfer-encoding|connection|proxy-.*|x-forwarded-.*|forwarded|x-http-method-override|x-http-method|x-method-override)$/i
// A separator the API could decode in the path after the address was checked.
const ENCODED_SEPARATOR = /\\|%2f|%5c/i
const ABSOLUTE = /^[a-z][a-z0-9+.-]*:|^\/\//i
const TEXT_TYPE = /^(text\/|application\/([\w.+-]*\+)?(json|xml|javascript|x-www-form-urlencoded|graphql|yaml|x-ndjson))/i
const JSON_START = /^\s*[[{]/

export type VaultApiItem = LoadedVaultItem & { config: LoadedVaultItem['config'] & { api: VaultApi } }

const hasApi = (item: LoadedVaultItem): item is VaultApiItem => !!item.config.api

export function attachedApis(agent: Parameters<typeof attachedVaultItems>[0]): VaultApiItem[] {
    return attachedVaultItems(agent).filter(hasApi)
}

// The address a request goes to, held under the API's own: same origin, same path or below it, once
// `..` and `%2e%2e` are resolved. Null for anything else.
export function urlUnder(baseUrl: string, path: string): URL | null {
    const trimmed = path.trim()
    if (ENCODED_SEPARATOR.test(trimmed.split(/[?#]/, 1)[0]!)) return null
    const base = new URL(baseUrl)
    const basePath = trimEndMatching(base.pathname, /\//)
    // An empty path or a query alone is the address itself, without a `/` it may not answer to.
    const under = trimmed === '' || trimmed.startsWith('?') ? trimmed : `/${trimmed.replace(/^\/+/, '')}`
    let target: URL
    try {
        target = ABSOLUTE.test(trimmed) ? new URL(trimmed) : new URL(`${base.origin}${basePath}${under}`)
    } catch {
        return null
    }
    target.hash = ''
    if (target.protocol !== 'https:' || target.origin !== base.origin || target.username || target.password) return null
    const underBase = basePath === '' || target.pathname === basePath || target.pathname.startsWith(`${basePath}/`)
    return underBase ? target : null
}

type Credentials = { header: string; shown: string; secrets: string[] }

function credentialsOf(item: VaultApiItem): Credentials | null | 'missing' {
    const { auth } = item.config.api
    if (auth.scheme === 'none') return null
    if (auth.scheme === 'bearer') {
        const token = item.env[auth.tokenVar]
        return token ? { header: `Bearer ${token}`, shown: `Bearer ${MASK}`, secrets: [token] } : 'missing'
    }
    // Many APIs take a key as the username and no password (`key:`), a few the other way round.
    const username = item.env[auth.usernameVar] ?? ''
    const password = item.env[auth.passwordVar] ?? ''
    if (!username && !password) return 'missing'
    const encoded = Buffer.from(`${username}:${password}`).toString('base64')
    // The username alone opens nothing, and words like `admin` show up in what an API answers: it is
    // masked only when it is the key.
    return { header: `Basic ${encoded}`, shown: `Basic ${MASK}`, secrets: [encoded, password || username] }
}

// An API that echoes the request back would hand the credentials to the coworker: never in a result.
function redact(text: string, secrets: string[]): string {
    return secrets.filter(secret => secret.length >= 3).reduce((out, secret) => out.split(secret).join(MASK), text)
}

function findApi(apis: VaultApiItem[], name: string): VaultApiItem | string {
    const byId = apis.find(item => item.id === name)
    if (byId) return byId
    const wanted = name.trim().toLowerCase()
    const named = apis.filter(item => item.config.name.trim().toLowerCase() === wanted)
    if (named.length === 1) return named[0]!
    const listed = apis.map(item => `"${item.config.name}" (id ${item.id})`).join(', ')
    return named.length > 1 ? `Several APIs are named "${name}": give the id of one of them (${listed}).` : `No API named "${name}" is attached to you. Attached: ${listed}.`
}

const methodsOf = (item: VaultApiItem, readOnly: boolean): ApiMethod[] => item.config.api.methods.filter(method => !readOnly || method === 'GET')

function describeApis(apis: VaultApiItem[], readOnly: boolean): string {
    const lines = apis.map(item => `- "${item.config.name}" (id ${item.id}): ${item.config.api.baseUrl}, ${methodsOf(item, readOnly).join(', ')}`)
    return [
        'Send an HTTPS request to an API of the workspace\'s Vault, without a shell. The engine adds its credentials itself: you never see nor send them, and never ask the user for them.',
        'Requests stay under the API\'s address and use only its allowed methods; anything else is refused.',
        'APIs attached to you:',
        ...lines,
    ].join('\n')
}

async function readBody(res: Response): Promise<{ text: string; note: string }> {
    if (!res.body) return { text: '', note: '' }
    const contentType = res.headers.get('content-type') ?? ''
    const { bytes, truncated } = await readHead(res.body, MAX_BODY_BYTES)
    if (contentType && !TEXT_TYPE.test(contentType)) return { text: '', note: `\n(${bytes.byteLength} bytes of ${contentType}, not shown)` }
    return { text: new TextDecoder().decode(bytes), note: truncated ? `\n(truncated at ${MAX_BODY_BYTES / 1024 / 1024} MB)` : '' }
}

const bodySchema = z.union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())])

export function apiRequestTools(ctx: RunContext, apis: VaultApiItem[] = attachedApis(ctx.agent), timeoutMs = API_REQUEST_TIMEOUT_MS): ToolSet {
    if (apis.length === 0) return {}
    const readOnly = !!ctx.agent.config.readOnly
    return {
        api_request: tool({
            description: describeApis(apis, readOnly),
            inputSchema: z.object({
                api: z.string().describe('The name (or id) of the API, as listed'),
                method: z.enum(API_METHODS),
                path: z.string().default('').describe('Path and query under the API\'s address, e.g. "shifts?date=2027-01-04"'),
                headers: z.record(z.string(), z.string()).optional().describe('Extra headers, e.g. Accept. Never Authorization: the engine adds it'),
                body: bodySchema.optional().describe('The body of a POST, PUT or PATCH: JSON (an object or an array) or text'),
            }),
            execute: async ({ api, method, path, headers = {}, body }, { abortSignal }) => {
                const found = findApi(apis, api)
                if (typeof found === 'string') return found
                const name = found.config.name
                const config = found.config.api
                const allowed = methodsOf(found, readOnly)
                if (!allowed.includes(method)) return `${method} is not allowed on ${name} (allowed: ${allowed.join(', ')}). Refused, nothing was sent.`
                const url = urlUnder(config.baseUrl, path)
                if (!url) return `${path} is outside ${config.baseUrl}, the only address ${name} may be called at. Refused, nothing was sent.`
                const reserved = Object.keys(headers).filter(header => RESERVED_HEADER.test(header))
                if (reserved.length > 0) return `${reserved.join(', ')} cannot be set: the engine sets ${reserved.length > 1 ? 'them' : 'it'} itself. Refused, nothing was sent.`
                if (body !== undefined && method === 'GET') return 'A GET request takes no body: put its parameters in the path\'s query. Refused, nothing was sent.'
                const credentials = credentialsOf(found)
                if (credentials === 'missing') return `The credentials of ${name} are missing in the Vault: ask an admin to set them there. Nothing was sent.`

                const sent = new Headers({ 'User-Agent': 'rerun-engine/1.0', ...headers })
                if (credentials) sent.set('Authorization', credentials.header)
                let payload: string | undefined
                if (body !== undefined) {
                    payload = typeof body === 'string' ? body : JSON.stringify(body)
                    const json = typeof body !== 'string' || (JSON_START.test(body) && parseJsonOr(body, undefined) !== undefined)
                    if (!sent.has('content-type')) sent.set('Content-Type', json ? 'application/json' : 'text/plain; charset=utf-8')
                }
                const secrets = credentials?.secrets ?? []
                const runSignal = ctx.abortSignal ?? abortSignal
                const signal = deadlineSignal(timeoutMs, runSignal)
                const requestLine = `${method} ${url.toString()}`
                try {
                    // Never followed: the credentials only go under the API's address.
                    const res = await fetchPublic(url.toString(), { method, headers: sent, body: payload, signal }, { maxRedirects: 0 })
                    const lines = [`[${res.status}] ${requestLine}`]
                    if (credentials) lines.push(`Authorization: ${credentials.shown}`)
                    const contentType = res.headers.get('content-type')
                    if (contentType) lines.push(`Content-Type: ${contentType}`)
                    const location = res.headers.get('location')
                    if (res.status >= 300 && res.status < 400 && location) lines.push(`Redirected to ${location}: not followed, ${name} is only called under ${config.baseUrl}.`)
                    const { text, note } = await readBody(res)
                    const shown = text ? `\n\n${await pageExcerpt(ctx.agent.id, 'api_request', redact(text, secrets))}` : ''
                    return redact(lines.join('\n'), secrets) + note + shown
                } catch (e) {
                    if (runSignal?.aborted) throw e
                    if (e instanceof NonPublicHostError) return `${requestLine} refused: ${e.message}. Only public hosts can be called.`
                    const reason = signal.aborted ? `timed out after ${Math.round(timeoutMs / 1000)} s` : (e as Error).message
                    return redact(`${requestLine} failed: ${reason}`, secrets)
                }
            },
        }),
    }
}
