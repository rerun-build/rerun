import { Agent, Pool, setGlobalDispatcher } from 'undici'

// undici closes a connection after 4 s without a call, unless the server says how long it keeps
// one (`Keep-Alive: timeout=`, which an engine sends). Supabase says nothing, so the hub opened a
// new TLS connection for most of its reads, two round trips before the query itself.
const LONG_KEEP_ALIVE_MS = 60_000

export function poolOptionsFor(origin: string, longLived: ReadonlySet<string>, options: object): object {
    return longLived.has(origin) ? { ...options, keepAliveTimeout: LONG_KEEP_ALIVE_MS } : options
}

function keepAliveDispatcher(longLivedOrigins: string[]): Agent {
    const longLived = new Set(longLivedOrigins)
    return new Agent({ factory: (origin, options) => new Pool(origin, poolOptionsFor(new URL(String(origin)).origin, longLived, options)) })
}

// Every other host keeps undici's defaults: a third party that drops idle connections early without
// saying so would otherwise fail the next call made on one.
export function installKeepAlive(): void {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!supabaseUrl) return
    setGlobalDispatcher(keepAliveDispatcher([new URL(supabaseUrl).origin]))
}
