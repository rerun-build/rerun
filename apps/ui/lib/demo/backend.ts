import { encodeReply } from 'react-server-dom-webpack/client'

import { actionResponse } from './flight'

export type DemoRow = Record<string, unknown>

type Answer = unknown | Response

type DemoRequest = { url: URL; method: string; params: Record<string, string>; body: unknown }

// A server action, as the module that exports it gives it to the client.
type ServerAction = (...args: never[]) => Promise<unknown>

export type DemoBackend = {
    // The rows of each table, as PostgREST would read them, embedded joins included.
    tables: Partial<Record<string, DemoRow[]>>
    // A table that takes writes: what it makes of the rows sent, answered as PostgREST would. The others stay frozen.
    writes?: Partial<Record<string, (rows: DemoRow[]) => DemoRow[]>>
    rpc?: Record<string, (args: Record<string, unknown>) => unknown>
    // `/api/agents/:id/health` → `{ id }`, read with GET or HEAD; `POST /api/chat` answers that write alone.
    routes: Record<string, (request: DemoRequest) => Answer | Promise<Answer>>
    actions: [action: ServerAction, answer: (...args: unknown[]) => unknown][]
}

// One answer of the demo to a server action, typed on the action itself.
export function answering<A extends (...args: never[]) => Promise<unknown>>(action: A, answer: (...args: Parameters<A>) => Awaited<ReturnType<A>>): DemoBackend['actions'][number] {
    return [action, answer as (...args: unknown[]) => unknown]
}

type Unanswered = { kind: 'table' | 'rpc' | 'route' | 'action' | 'outside'; what: string }

declare global {
    interface Window {
        __demoUnanswered?: Unanswered[]
    }
}

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(value === undefined ? null : JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })

export function unanswered(entry: Unanswered) {
    const list = (window.__demoUnanswered ??= [])
    if (list.some(known => known.kind === entry.kind && known.what === entry.what)) return
    list.push(entry)
    if (process.env.NODE_ENV !== 'production') console.warn(`[demo] nothing answers ${entry.kind} ${entry.what}`)
}

const RESERVED_PARAMS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

function listOf(value: string): string[] {
    return value
        .replace(/^\(|\)$/g, '')
        .split(',')
        .map(item => item.trim().replace(/^"|"$/g, ''))
}

function matches(row: DemoRow, column: string, condition: string): boolean {
    const negated = condition.startsWith('not.')
    const [operator, ...rest] = (negated ? condition.slice(4) : condition).split('.')
    const operand = rest.join('.')
    const value = row[column]
    const text = value === null || value === undefined ? null : typeof value === 'object' ? JSON.stringify(value) : String(value)
    const holds = (() => {
        switch (operator) {
            case 'eq':
                return text === operand
            case 'neq':
                return text !== operand
            case 'in':
                return text !== null && listOf(operand).includes(text)
            case 'is':
                return operand === 'null' ? text === null : text === operand
            case 'gt':
                return text !== null && text > operand
            case 'gte':
                return text !== null && text >= operand
            case 'lt':
                return text !== null && text < operand
            case 'lte':
                return text !== null && text <= operand
            case 'like':
            case 'ilike': {
                const pattern = new RegExp(`^${operand.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*')}$`, operator === 'ilike' ? 'i' : '')
                return text !== null && pattern.test(text)
            }
            default:
                return true
        }
    })()
    return negated ? !holds : holds
}

function compare(a: unknown, b: unknown): number {
    if (a === b) return 0
    if (a === null || a === undefined) return 1
    if (b === null || b === undefined) return -1
    return a < b ? -1 : 1
}

function ordered(rows: DemoRow[], order: string | null): DemoRow[] {
    if (!order) return rows
    const keys = order.split(',').map(part => {
        const [column, direction] = part.split('.')
        return { column, sign: direction === 'desc' ? -1 : 1 }
    })
    return [...rows].sort((a, b) => {
        for (const { column, sign } of keys) {
            const order = compare(a[column], b[column])
            if (order !== 0) return order * sign
        }
        return 0
    })
}

function readTable(backend: DemoBackend, table: string, url: URL, request: Request): Response {
    const rows = backend.tables[table]
    if (rows === undefined) unanswered({ kind: 'table', what: table })
    let found = (rows ?? []).filter(row => [...url.searchParams].every(([column, condition]) => RESERVED_PARAMS.has(column) || column === 'or' || column === 'and' || column.includes('.') || matches(row, column, condition)))
    found = ordered(found, url.searchParams.get('order'))
    const total = found.length
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = url.searchParams.get('limit')
    found = found.slice(offset, limit === null ? undefined : offset + Number(limit))
    const range = { 'content-range': `${found.length === 0 ? '*' : `${offset}-${offset + found.length - 1}`}/${total}` }
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers: range })
    if (request.headers.get('accept')?.startsWith('application/vnd.pgrst.object+json')) {
        if (found.length === 1) return json(found[0], 200, range)
        return json({ code: 'PGRST116', details: `The result contains ${found.length} rows`, hint: null, message: 'JSON object requested, multiple (or no) rows returned' }, 406)
    }
    return json(found, 200, range)
}

async function bodyOf(request: Request): Promise<unknown> {
    const text = await request.text()
    if (!text) return null
    try {
        return JSON.parse(text)
    } catch {
        return text
    }
}

async function answerRest(backend: DemoBackend, url: URL, request: Request): Promise<Response> {
    const path = url.pathname.slice('/rest/v1/'.length)
    if (path.startsWith('rpc/')) {
        const name = path.slice(4)
        const answer = backend.rpc?.[name]
        if (!answer) {
            unanswered({ kind: 'rpc', what: name })
            return json(null)
        }
        const args = request.method === 'GET' ? Object.fromEntries(url.searchParams) : ((await bodyOf(request)) as Record<string, unknown>)
        return json(await answer(args ?? {}))
    }
    if (request.method === 'GET' || request.method === 'HEAD') return readTable(backend, path, url, request)
    const body = await bodyOf(request)
    const sent = (Array.isArray(body) ? body : body === null ? [] : [body]) as DemoRow[]
    // A write goes nowhere, unless its table takes it: the demo keeps its frozen rows.
    const written = backend.writes?.[path]?.(sent) ?? sent
    if (!request.headers.get('prefer')?.includes('return=representation')) return new Response(null, { status: 204 })
    return json(written, 201)
}

type CompiledRoute = { methods: string[]; pattern: RegExp; names: string[]; answer: DemoBackend['routes'][string] }

const READS = ['GET', 'HEAD']
const ROUTE_METHOD = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (\/.*)$/

// A write never gets the answer of a read on the same address: a route names its method, a read by default.
function compileRoutes(routes: DemoBackend['routes']): CompiledRoute[] {
    return Object.entries(routes).map(([key, answer]) => {
        const named = ROUTE_METHOD.exec(key)
        const path = named ? named[2] : key
        const names: string[] = []
        const source = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, name: string) => {
            names.push(name)
            return '([^/]+)'
        })
        return { methods: named ? [named[1]] : READS, pattern: new RegExp(`^${source}$`), names, answer }
    })
}

async function answerRoute(routes: CompiledRoute[], url: URL, request: Request): Promise<Response> {
    for (const route of routes) {
        if (!route.methods.includes(request.method)) continue
        const match = route.pattern.exec(url.pathname)
        if (!match) continue
        const params = Object.fromEntries(route.names.map((name, index) => [name, decodeURIComponent(match[index + 1])]))
        const answer = await route.answer({ url, method: request.method, params, body: READS.includes(request.method) ? null : await bodyOf(request) })
        return answer instanceof Response ? answer : json(answer ?? null)
    }
    unanswered({ kind: 'route', what: `${request.method} ${url.pathname}` })
    return json({ error: 'Not part of the demo' }, 503)
}

// A plain function (a test imports the action's module as it is) has no id: its answer is never asked.
async function idOf(action: ServerAction): Promise<string | null> {
    const reply = await encodeReply(action).catch(() => null)
    if (reply === null || typeof reply === 'string') return null
    for (const [, part] of reply) {
        if (typeof part !== 'string') continue
        const reference = JSON.parse(part) as { id?: string }
        if (reference.id) return reference.id
    }
    return null
}

// The values React writes in a reply under a `$` (`encodeReply`): what the arguments of an action need.
function replyValue(_key: string, value: unknown): unknown {
    if (typeof value !== 'string' || !value.startsWith('$')) return value
    if (value === '$undefined') return undefined
    if (value === '$NaN') return NaN
    if (value === '$Infinity') return Infinity
    if (value === '$-Infinity') return -Infinity
    if (value.startsWith('$$')) return value.slice(1)
    if (value.startsWith('$D')) return new Date(value.slice(2))
    if (value.startsWith('$n')) return BigInt(value.slice(2))
    return value
}

async function argumentsOf(request: Request): Promise<unknown[]> {
    const type = request.headers.get('content-type') ?? ''
    const root = type.startsWith('multipart/form-data') ? (await request.formData()).get('0') : await request.text()
    if (typeof root !== 'string' || !root) return []
    try {
        const args = JSON.parse(root, replyValue) as unknown
        return Array.isArray(args) ? args : []
    } catch {
        return []
    }
}

function answerActions(actions: DemoBackend['actions']) {
    let byId: Promise<Map<string, DemoBackend['actions'][number][1]>> | null = null
    const resolve = () =>
        (byId ??= Promise.all(actions.map(async ([action, answer]) => [await idOf(action), answer] as const)).then(
            entries => new Map(entries.filter((entry): entry is readonly [string, DemoBackend['actions'][number][1]] => entry[0] !== null)),
        ))
    return async (id: string, request: Request): Promise<Response> => {
        const answer = (await resolve()).get(id)
        if (!answer) {
            unanswered({ kind: 'action', what: id })
            return actionResponse(null)
        }
        return actionResponse(await answer(...(await argumentsOf(request))))
    }
}

const SAME_ORIGIN_PASSTHROUGH = /^\/(_next|email|favicon|icons|images|fonts|brand|og)\b|\.(?:js|css|woff2?|png|jpe?g|webp|svg|gif|ico|mp4|webm|json|txt)$/

// Every request of the page is answered here, from frozen fixtures: the Supabase tables and functions,
// the app's API routes and its server actions. What the demo does not answer is refused and listed in
// `window.__demoUnanswered`, never sent to a real backend.
export function installDemoBackend(backend: DemoBackend) {
    const networkFetch = window.fetch.bind(window)
    const supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://supabase.invalid').origin
    const routes = compileRoutes(backend.routes)
    const action = answerActions(backend.actions)

    window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
        // What the page inlines (a library's WASM as a data: URL, a blob it made) never leaves the browser.
        if (url.protocol === 'data:' || url.protocol === 'blob:') return networkFetch(input, init)
        const request = new Request(input, init)
        if (url.origin === supabaseOrigin) {
            if (url.pathname.startsWith('/rest/v1/')) return answerRest(backend, url, request)
            unanswered({ kind: 'outside', what: `supabase ${url.pathname}` })
            return json({ error: 'Not part of the demo' }, 503)
        }
        if (url.origin !== window.location.origin) {
            unanswered({ kind: 'outside', what: url.origin })
            return json({ error: 'Not part of the demo' }, 503)
        }
        const actionId = request.headers.get('next-action')
        if (actionId) return action(actionId, request)
        if (url.pathname.startsWith('/api/')) return answerRoute(routes, url, request)
        // The router's own fetches stay inside the demo: a prefetch of another page of the app would reach
        // the proxy, which provisions a session.
        if (request.headers.get('rsc') && !url.pathname.startsWith('/demo/')) return new Response(null, { status: 204 })
        if (SAME_ORIGIN_PASSTHROUGH.test(url.pathname) || url.pathname.startsWith('/demo/')) return networkFetch(input, init)
        unanswered({ kind: 'outside', what: url.pathname })
        return json({ error: 'Not part of the demo' }, 503)
    }
}
