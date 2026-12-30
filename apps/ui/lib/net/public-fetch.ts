import dns from 'node:dns'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { announcesMoreThan, bestEffort } from '@rerun/contracts'
import { Agent } from 'undici'
import { discardBody } from './discard-body'

const FETCH_TIMEOUT_MS = 10_000
// A public address answers whatever it likes, for as long as it likes: past this, reading its answer fails.
const PUBLIC_FETCH_MAX_BYTES = 10 * 1024 * 1024
const MAX_REDIRECTS = 3

const NON_PUBLIC = new BlockList()
for (const [network, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.168.0.0', 16],
    ['224.0.0.0', 3],
] as const)
    NON_PUBLIC.addSubnet(network, prefix, 'ipv4')
for (const [network, prefix] of [
    ['::', 127],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8],
] as const)
    NON_PUBLIC.addSubnet(network, prefix, 'ipv6')

function isPublicAddress(address: string, family: number): boolean {
    return !NON_PUBLIC.check(address, family === 6 ? 'ipv6' : 'ipv4')
}

// The request leaves from our own network, so the host is judged by where it resolves, not by how
// it is spelled: a public name pointing at 169.254.169.254 is refused like the address itself. A name
// only a private DNS answers (a Tailscale MagicDNS name, a VPN's) does not resolve here at all.
export async function hostReach(hostname: string): Promise<'public' | 'private' | 'unresolved'> {
    const host = hostname.replace(/^\[|\]$/g, '')
    let addresses: { address: string; family: number }[]
    try {
        addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true })
    } catch {
        return 'unresolved'
    }
    if (addresses.length === 0) return 'unresolved'
    return addresses.every(({ address, family }) => isPublicAddress(address, family)) ? 'public' : 'private'
}

export async function resolvesToPublicAddresses(hostname: string): Promise<boolean> {
    return (await hostReach(hostname)) === 'public'
}

export async function assertPublicUrl(url: string): Promise<URL> {
    const parsed = new URL(url)
    if (!/^https?:$/.test(parsed.protocol) || !(await resolvesToPublicAddresses(parsed.hostname))) throw new Error(`${parsed.host || url} is not a public host`)
    return parsed
}

// The check above resolves the name once, the connection resolves it again: a name that answers a
// public address to the first and a private one to the second would get through. The connection
// reads its own answer through this lookup, so whatever address it dials has passed the same check.
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, '')
        if (addresses.length === 0 || !addresses.every(({ address, family }) => isPublicAddress(address, family))) {
            return callback(Object.assign(new Error(`${hostname} is not a public host`), { code: 'ENOTPUBLIC' }), '')
        }
        if (options.all) return callback(null, addresses)
        callback(null, addresses[0].address, addresses[0].family)
    })
}

const publicOnlyDispatcher = new Agent({ connect: { lookup: publicOnlyLookup } })

export class ResponseTooLargeError extends Error {
    constructor(readonly maxBytes: number) {
        super(`The answer is longer than ${maxBytes} bytes`)
        this.name = 'ResponseTooLargeError'
    }
}

// Reading past `maxBytes` fails with a ResponseTooLargeError. Nothing is pulled before somebody reads,
// so a caller that only looks at the status and the headers still lets the body go untouched.
function cappedBody(res: Response, maxBytes: number): ReadableStream<Uint8Array> | null {
    const source = res.body
    if (!source) return null
    if (announcesMoreThan(res, maxBytes)) {
        bestEffort(source.cancel(), 'discard a capped read')
        return new ReadableStream({ start: controller => controller.error(new ResponseTooLargeError(maxBytes)) })
    }
    const reader = source.getReader()
    let size = 0
    return new ReadableStream<Uint8Array>(
        {
            async pull(controller) {
                const { done, value } = await reader.read()
                if (done) return controller.close()
                size += value.byteLength
                if (size > maxBytes) {
                    bestEffort(reader.cancel(), 'discard a capped read')
                    return controller.error(new ResponseTooLargeError(maxBytes))
                }
                controller.enqueue(value)
            },
            cancel: reason => reader.cancel(reason),
        },
        { highWaterMark: 0 },
    )
}

function withCappedBody(res: Response, maxBytes: number): Response {
    const body = cappedBody(res, maxBytes)
    if (!body) return res
    const capped = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
    Object.defineProperty(capped, 'url', { value: res.url })
    Object.defineProperty(capped, 'redirected', { value: res.redirected })
    return capped
}

type FetchPublicOptions = { timeoutMs?: number; maxRedirects?: number; maxBytes?: number }

// Only GET and HEAD follow a redirect, each hop re-checked. A POST gets its 3xx back as is: a token
// or registration endpoint has no reason to redirect, and replaying the body elsewhere would leak it.
export async function fetchPublic(url: string, init: RequestInit = {}, { timeoutMs = FETCH_TIMEOUT_MS, maxRedirects = MAX_REDIRECTS, maxBytes = PUBLIC_FETCH_MAX_BYTES }: FetchPublicOptions = {}): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase()
    const followsRedirects = method === 'GET' || method === 'HEAD'
    let current = url
    for (let hop = 0; ; hop++) {
        await assertPublicUrl(current)
        const res = await fetch(current, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), dispatcher: publicOnlyDispatcher } as RequestInit)
        const location = res.headers.get('location')
        if (!followsRedirects || res.status < 300 || res.status >= 400 || !location || hop >= maxRedirects) return withCappedBody(res, maxBytes)
        discardBody(res)
        current = new URL(location, current).toString()
    }
}
