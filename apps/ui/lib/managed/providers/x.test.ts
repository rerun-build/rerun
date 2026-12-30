import { afterEach, describe, expect, it, vi } from 'vitest'
import { endlessBody } from '@/test/endless-body'
import { buildManagedAuthorizeUrl } from '../oauth'
import { getTool } from '../types'
import { xProvider } from './x'
import { X_PRICES, xPricing } from './x-pricing'

// The image is fetched from the hub's network: every host is resolved first, and a private one refused.
vi.mock('node:dns/promises', () => ({
    lookup: async (host: string) => [{ address: host === 'metadata.test' ? '169.254.169.254' : '93.184.216.34', family: 4 }],
}))

type Call = { url: URL; method: string; auth: string | null; body: BodyInit | null | undefined }

function stubX(answer: (call: Call) => { status?: number; body: unknown; type?: string }): Call[] {
    const calls: Call[] = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit = {}) => {
            const call = { url: new URL(input), method: init.method ?? 'GET', auth: new Headers(init.headers).get('authorization'), body: init.body }
            calls.push(call)
            const { status = 200, body, type = 'application/json' } = answer(call)
            return new Response(body instanceof ArrayBuffer ? body : JSON.stringify(body), { status, headers: { 'content-type': type } })
        })
    )
    return calls
}

const ME = { data: { id: '42', username: 'rerun', name: 'Rerun' } }

function tool(name: string) {
    const found = getTool(xProvider, name)
    if (!found) throw new Error(`no tool ${name}`)
    return found
}

const jsonBody = (call: Call | undefined) => JSON.parse(String(call?.body))

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('x provider oauth', () => {
    it('signs in with PKCE, the scopes a post and a message need, and a refresh token', () => {
        const ctx = { verifier: 'v', agentId: 'a', key: 'x', provider: 'x', serverName: 'x', redirectUri: 'https://app.rerun.build/api/oauth/managed/x/callback' }
        const url = new URL(buildManagedAuthorizeUrl(xProvider.oauth, 'client', ctx, 'chal', 'st'))
        expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize')
        expect(url.searchParams.get('code_challenge_method')).toBe('S256')
        expect(url.searchParams.get('scope')?.split(' ')).toEqual(expect.arrayContaining(['tweet.write', 'dm.write', 'media', 'offline.access']))
        expect(xProvider.oauth.tokenAuthMethod).toBe('client_secret_basic')
    })

    it('labels the connection with the @username', async () => {
        stubX(() => ({ body: ME }))
        await expect(xProvider.oauth.accountEmail?.('t')).resolves.toBe('@rerun')
    })

    it('tells the engine which tools write', () => {
        const writing = xProvider.tools.filter(t => t.annotations?.readOnlyHint === false).map(t => t.name)
        expect(writing.sort()).toEqual(['x_create_post', 'x_delete_post', 'x_send_dm'])
        expect(xProvider.tools.every(t => t.annotations)).toBe(true)
    })
})

describe('x tools', () => {
    it('posts a reply with the user token', async () => {
        const calls = stubX(() => ({ body: { data: { id: '9', text: 'Thanks!' } } }))
        await tool('x_create_post').execute({ text: 'Thanks!', replyToPostId: '1888' }, 'user-token')
        expect(calls[0]?.url.pathname).toBe('/2/tweets')
        expect(calls[0]?.auth).toBe('Bearer user-token')
        expect(jsonBody(calls[0])).toEqual({ text: 'Thanks!', reply: { in_reply_to_tweet_id: '1888' } })
    })

    it('uploads each image first, then names it on the post', async () => {
        const calls = stubX(call => {
            if (call.url.hostname === 'files.rerun.build') return { body: new ArrayBuffer(8), type: 'image/png' }
            if (call.url.pathname === '/2/media/upload') return { body: { data: { id: 'm1' } } }
            return { body: { data: { id: '9', text: 'Look' } } }
        })
        await tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://files.rerun.build/a.png'] }, 't')
        const upload = calls.find(call => call.url.pathname === '/2/media/upload')
        expect((upload?.body as FormData).get('media_category')).toBe('tweet_image')
        expect(jsonBody(calls.at(-1))).toEqual({ text: 'Look', media: { media_ids: ['m1'] } })
    })

    it('refuses what is not an image before posting anything', async () => {
        const calls = stubX(() => ({ body: { ok: true }, type: 'text/html' }))
        await expect(tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://example.com/page'] }, 't')).rejects.toThrow('not an image')
        expect(calls.some(call => call.url.pathname === '/2/tweets')).toBe(false)
    })

    it('stops reading an image that never ends at the 5 MB X takes, and posts nothing', async () => {
        const image = endlessBody()
        const fetchMock = vi.fn(async (input: string) => (new URL(input).hostname === 'files.rerun.build' ? new Response(image.stream, { headers: { 'content-type': 'image/png' } }) : Response.json({ data: { id: '9' } })))
        vi.stubGlobal('fetch', fetchMock)
        await expect(tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://files.rerun.build/a.png'] }, 't')).rejects.toThrow('5 MB')
        expect(image.pulled()).toBeLessThanOrEqual(5 * 1024 * 1024 + 64 * 1024)
        expect(fetchMock).toHaveBeenCalledOnce()
    })

    it('refuses an image announced past 5 MB without reading it', async () => {
        const image = endlessBody()
        vi.stubGlobal('fetch', vi.fn(async () => new Response(image.stream, { headers: { 'content-type': 'image/png', 'content-length': String(50 * 1024 * 1024) } })))
        await expect(tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://files.rerun.build/a.png'] }, 't')).rejects.toThrow('5 MB')
        expect(image.pulled()).toBeLessThanOrEqual(64 * 1024)
    })

    it('never fetches an image on a private address', async () => {
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        await expect(tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://metadata.test/latest/meta-data'] }, 't')).rejects.toThrow('not a public host')
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('fetches an image with a deadline, through the public-only connection', async () => {
        const calls = stubX(call => {
            if (call.url.hostname === 'files.rerun.build') return { body: new ArrayBuffer(1024 * 1024), type: 'image/png' }
            if (call.url.pathname === '/2/media/upload') return { body: { data: { id: 'm1' } } }
            return { body: { data: { id: '9', text: 'Look' } } }
        })
        await tool('x_create_post').execute({ text: 'Look', imageUrls: ['https://files.rerun.build/a.png'] }, 't')
        const init = vi.mocked(fetch).mock.calls[0]?.[1] as (RequestInit & { dispatcher?: unknown }) | undefined
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        expect(init?.dispatcher).toBeDefined()
        expect(calls.some(call => call.url.pathname === '/2/tweets')).toBe(true)
    })

    it('reads the mentions of the connected account from the newest one seen', async () => {
        const calls = stubX(call => ({ body: call.url.pathname === '/2/users/me' ? ME : { data: [] } }))
        await tool('x_list_mentions').execute({ sinceId: '100', maxResults: 500 }, 't')
        const mentions = calls[1]!.url
        expect(mentions.pathname).toBe('/2/users/42/mentions')
        expect(mentions.searchParams.get('since_id')).toBe('100')
        expect(mentions.searchParams.get('max_results')).toBe('100')
        expect(mentions.searchParams.get('expansions')).toBe('author_id')
    })

    it("says when Rerun's X access is paused, not the user's account", async () => {
        stubX(() => ({ status: 402, body: { type: 'https://api.x.com/2/problems/credits-depleted', title: 'Credits depleted' } }))
        await expect(tool('x_get_me').execute({}, 't')).rejects.toThrow('not about their account')
    })

    it('asks to wait on a 429 instead of retrying', async () => {
        stubX(() => ({ status: 429, body: { title: 'Too Many Requests' } }))
        await expect(tool('x_send_dm').execute({ recipientId: '7', text: 'hi' }, 't')).rejects.toThrow('do not retry')
    })
})

describe('x pricing', () => {
    it('checks the credit for a link at the worst, even a bare domain', () => {
        expect(xPricing.estimate('x_create_post', { text: 'hello' })).toEqual({ operation: 'post', costMicros: X_PRICES.post })
        expect(xPricing.estimate('x_create_post', { text: 'see rerun.build' })).toEqual({ operation: 'post', costMicros: X_PRICES.postWithLink })
    })

    it.each([
        'read docs.rerun.build/path?q=1#f',
        '(rerun.build)',
        'ping me at a@b.com',
        'Visit rerun.build.',
        'Go to rerun.build: it is live',
        'Link:https://rerun.build',
        'rerun.build:8080/x',
        'https://é.com',
    ])('prices a link whatever touches it: %s', text => {
        expect(xPricing.estimate('x_create_post', { text })?.costMicros).toBe(X_PRICES.postWithLink)
    })

    it.each(['ver 1.2 is out', 'see the path/to/file', 'just plain words here'])('prices a text without a link as a plain post: %s', text => {
        expect(xPricing.estimate('x_create_post', { text })?.costMicros).toBe(X_PRICES.post)
    })

    it.each(['a-', 'a ', 'a.aa_'])('prices the longest post X takes in bounded time: %j repeated', unit => {
        const text = unit.repeat(25_000 / unit.length)
        const started = performance.now()
        const charge = xPricing.estimate('x_create_post', { text })
        expect(performance.now() - started).toBeLessThan(50)
        expect(charge?.costMicros).toBe(X_PRICES.post)
    })

    it('prices a text longer than any post at the worst, without reading it', () => {
        const text = 'a '.repeat(5_000_000)
        const started = performance.now()
        const charge = xPricing.estimate('x_create_post', { text })
        expect(performance.now() - started).toBeLessThan(50)
        expect(charge?.costMicros).toBe(X_PRICES.postWithLink)
    })

    it('bills a link only when X stored one', () => {
        expect(xPricing.actual('x_create_post', { text: 'see rerun.build' }, { data: { id: '1', text: 'see https://t.co/abc' } })?.costMicros).toBe(X_PRICES.postWithLink)
        expect(xPricing.actual('x_create_post', { text: 'Node.js rocks' }, { data: { id: '1', text: 'Node.js rocks' } })?.costMicros).toBe(X_PRICES.post)
    })

    it('does not take the link X adds for the images for a link of the text', () => {
        const image = { imageUrls: ['https://files.rerun.build/a.png'] }
        expect(xPricing.actual('x_create_post', { text: 'Look', ...image }, { data: { id: '1', text: 'Look https://t.co/m' } })?.costMicros).toBe(X_PRICES.post)
        expect(xPricing.actual('x_create_post', { text: 'see rerun.build', ...image }, { data: { id: '1', text: 'see https://t.co/a https://t.co/m' } })?.costMicros).toBe(X_PRICES.postWithLink)
    })

    it('bills a read for what came back, with the authors, not the lookup of the connected account', () => {
        const result = { data: [{ id: '1' }, { id: '2' }], includes: { users: [{ id: 'u' }] } }
        expect(xPricing.actual('x_list_mentions', {}, result)?.costMicros).toBe(2 * X_PRICES.postRead + X_PRICES.userRead)
        expect(xPricing.estimate('x_list_mentions', { maxResults: 5 })?.costMicros).toBe(5 * (X_PRICES.postRead + X_PRICES.userRead))
    })

    it('prices every tool for the coworker', () => {
        for (const t of xProvider.tools) expect(xPricing.priceNote(t.name, cost => `${cost}`)).toMatch(/^Costs /)
    })
})
