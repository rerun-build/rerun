import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { announcesMoreThan, bestEffort, readCapped, readHead, stripHtml } from '@rerun/contracts'
import { resolveInWorkspace } from '../sandbox.js'
import { deadlineSignal } from '../../lib/abort.js'
import { NonPublicHostError, fetchPublic } from '../../lib/public-fetch.js'
import { PUBLIC_HTTP_URL_MESSAGE, publicHttpUrl } from '../url.js'
import { HostBreaker, hostOf, isFailureStatus, withHostBreaker, type HostAttempt } from '../host-breaker.js'
import type { RunContext } from '../../runtime/context.js'
import { HUB_ROUTES, hubRead, type HubCaller } from '../../runtime/hub-fetch.js'
import { pageFacts } from './page-facts.js'
import { savePage, textExtension } from './page-file.js'
import { pageExcerpt } from './page-excerpt.js'
import { sessionWebCache } from './web-cache.js'
import { productName, productText } from '../../brand/brand.js'
import { paidDataOfferedSoFar } from '../../paid-data/price.js'

export const FETCH_TIMEOUT_MS = 30_000
const SEARCH_TIMEOUT_MS = 15_000
const HUB_FETCH_TIMEOUT_MS = 60_000
const MAX_REDIRECTS = 10

const USER_AGENT = { 'User-Agent': 'rerun-engine/1.0' }

function failureReason(e: unknown, signal: AbortSignal, timeoutMs: number): string {
    return signal.aborted ? `timed out after ${Math.round(timeoutMs / 1000)} s` : (e as Error).message
}

const refusal = (verb: string, e: NonPublicHostError, url: string): HostAttempt => ({ text: `${verb} refused: ${e.message} (${url}), ${PUBLIC_HTTP_URL_MESSAGE}.`, failed: false })

// What a coworker auditing a site must not read as a fact about it: the status went to our reader,
// from a datacenter with our user agent, and a URL it guessed proves nothing when it does not exist.
function statusLine(status: number, url: string): string {
    if (isFailureStatus(status)) return `[${status}] ${url} (sent to ${productName()}'s reader: not proof that Google or visitors get the same)`
    if (status === 404 || status === 410) return `[${status}] ${url} (no page here: if you guessed this URL instead of following a link, that is not proof of a broken page)`
    return `[${status}] ${url}`
}

const MAX_PAGE_BYTES = 10 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 50_000_000

async function readPage(res: Response): Promise<{ body: string; truncated: boolean }> {
    if (!res.body) return { body: '', truncated: false }
    const { bytes, truncated } = await readHead(res.body, MAX_PAGE_BYTES)
    return { body: new TextDecoder().decode(bytes), truncated }
}

const truncatedLine = (truncated: boolean) => (truncated ? `\n(truncated at ${MAX_PAGE_BYTES / 1024 / 1024} MB: only the start of this page was read)` : '')

function isHtml(res: Response): boolean {
    return (res.headers.get('content-type') ?? '').toLowerCase().includes('html')
}

type SearchResult = { title: string; url: string; snippet: string }

async function searchHub(caller: HubCaller, query: string, maxResults: number): Promise<SearchResult[]> {
    const answer = await hubRead(HUB_ROUTES.search, { method: 'POST', body: JSON.stringify({ query, maxResults }) }, { caller, timeoutMs: SEARCH_TIMEOUT_MS }, async res => {
        if (!res.ok) {
            const body = (await res.json().catch(() => null)) as { error?: string } | null
            throw new Error(body?.error ?? `the ${productName()} hub answered ${res.status}`)
        }
        const data = (await res.json()) as { results?: SearchResult[] }
        return data.results ?? []
    })
    if (!answer) throw new Error(productText('web search is unavailable: the engine is not linked to a Rerun hub'))
    return answer.value
}

function isRefusal(status: number | null): boolean {
    return status === null || status === 403 || status === 429 || status >= 500
}

// Second try for a page the box could not read itself: the hub reads it from a network sites do not
// refuse. Null whenever that does not yield a page, so the caller reports its own failure.
type HubPage = { markdown: string; rawHtml: string | null }

async function fetchThroughHub(caller: HubCaller, url: string, directStatus: number | null, runSignal?: AbortSignal): Promise<HubPage | null> {
    try {
        const answer = await hubRead(HUB_ROUTES.fetch, { method: 'POST', body: JSON.stringify({ url, directStatus }) }, { caller, timeoutMs: HUB_FETCH_TIMEOUT_MS, signal: runSignal }, async (res): Promise<HubPage | null> => {
            if (!res.ok) return null
            const data = (await res.json()) as { markdown?: string; rawHtml?: string }
            return data.markdown ? { markdown: data.markdown, rawHtml: data.rawHtml || null } : null
        })
        return answer?.value ?? null
    } catch (e) {
        if (runSignal?.aborted) throw e
        return null
    }
}

const savedLine = (saved: string | null): string => (saved ? `\nSaved whole: ${saved} (read or grep it for anything this result leaves out)` : '')

function saveHubPage(agentId: string, url: string, page: HubPage): Promise<string | null> {
    return savePage(agentId, { url, view: 'rendered', ...(page.rawHtml ? { body: page.rawHtml, ext: 'html' } : { body: page.markdown, ext: 'md' }) })
}

async function hubPageText(agentId: string, url: string, note: string, page: HubPage, saved: string | null): Promise<string> {
    const facts = page.rawHtml ? pageFacts(page.rawHtml, { url, source: 'rendered' }) : null
    return `[200] ${url} ${note}${savedLine(saved)}\n\n${facts ? `${facts}\n\n` : ''}${await pageExcerpt(agentId, 'web_fetch', page.markdown)}`
}

const WEB_FETCH_DESCRIPTION =
    'Fetch a URL and return its text content (HTML is stripped to plain text). An HTML page starts with its page facts as the site serves them, before JavaScript: title, meta description, canonical, robots, hreflang, JSON-LD types, h1 and links, including those of the navigation and footer. Every page read is also saved whole under .rerun/pages/ in your workspace, to grep for anything the result leaves out.'

const webSearchDescription = (paidData: boolean): string => `Search the web and return ranked results (title, URL, snippet). Use this to discover sources before fetching them.${paidData ? ' For people and their work emails or phones, lists of companies, social profiles and posts, SEO numbers or Google and Maps rows, use paid_data instead: it returns that as structured, verified rows, where a web search only finds pages that may mention it.' : ''}`

// Only an answer is kept: a page that failed or a search that failed is asked again next time.
const readsAPage = (text: string) => /^\[2\d\d\]/.test(text)
const answersASearch = (text: string) => !text.startsWith('Search failed')

export function webTools(ctx: RunContext, fetchTimeoutMs = FETCH_TIMEOUT_MS): ToolSet {
    const id = ctx.agent.id
    const breaker = ctx.hostBreaker ?? new HostBreaker()
    const hostsOfUrl = (url: string) => {
        const host = hostOf(url)
        return host ? [host] : []
    }
    const cache = sessionWebCache(id, ctx.sessionId)
    return {
        web_fetch: tool({
            description: WEB_FETCH_DESCRIPTION,
            inputSchema: z.object({ url: publicHttpUrl, raw: z.boolean().default(false).describe('Return raw body instead of stripped text') }),
            execute: async ({ url, raw }, { abortSignal }) =>
                cache.read(`fetch ${raw ? 'raw' : 'text'} ${url}`, readsAPage, () => withHostBreaker(breaker, hostsOfUrl(url), async (): Promise<HostAttempt> => {
                    const runSignal = ctx.abortSignal ?? abortSignal
                    const signal = deadlineSignal(fetchTimeoutMs, runSignal)
                    let directStatus: number | null = null
                    let direct: HostAttempt
                    try {
                        const res = await fetchPublic(url, { headers: USER_AGENT, signal }, { maxRedirects: MAX_REDIRECTS })
                        const { body, truncated } = await readPage(res)
                        directStatus = res.status
                        const finalUrl = res.url || url
                        const xRobotsTag = res.headers.get('x-robots-tag')
                        const facts =
                            !raw && res.status < 400 && isHtml(res)
                                ? pageFacts(body, { url, source: 'served', xRobotsTag, redirectedTo: finalUrl !== url ? finalUrl : null })
                                : null
                        const contentType = res.headers.get('content-type')
                        const ext = textExtension(contentType)
                        const saved = ext ? await savePage(id, { url, view: 'served', body, ext, status: res.status, finalUrl, contentType, xRobotsTag }) : null
                        const text = raw ? body : stripHtml(body)
                        direct = { text: `${statusLine(res.status, url)}${truncatedLine(truncated)}${savedLine(saved)}\n\n${facts ? `${facts}\n\n` : ''}${await pageExcerpt(id, 'web_fetch', text)}`, failed: isFailureStatus(res.status) }
                    } catch (e) {
                        if (runSignal?.aborted) throw e
                        if (e instanceof NonPublicHostError) return refusal('Fetch', e, url)
                        direct = { text: `Fetch failed: ${failureReason(e, signal, fetchTimeoutMs)} (${url}). This is ${productName()}'s reader failing, not proof that the site is down.`, failed: true }
                    }
                    if (raw || !isRefusal(directStatus)) return direct

                    const page = await fetchThroughHub(ctx.agent, url, directStatus, runSignal)
                    if (!page) return direct
                    const note =
                        directStatus === null
                            ? productText("(read through Rerun: Rerun's reader could not reach the site directly, not proof that the site is down)")
                            : productText(`(read through Rerun: the site answered ${directStatus} to Rerun's reader, not proof that Google or visitors get the same)`)
                    return { text: await hubPageText(id, url, note, page, await saveHubPage(id, url, page)), failed: false }
                })),
        }),
        web_search: tool({
            description: webSearchDescription(ctx.agent.config.tools.paidData && paidDataOfferedSoFar()),
            inputSchema: z.object({ query: z.string(), maxResults: z.number().int().positive().max(20).default(5) }),
            execute: async ({ query, maxResults }) =>
                cache.read(`search ${maxResults} ${query.trim().replace(/\s+/g, ' ').toLowerCase()}`, answersASearch, async () => {
                    try {
                        const results = await searchHub(ctx.agent, query, maxResults)
                        if (results.length === 0) return 'No results.'
                        return results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n\n')
                    } catch (e) {
                        return `Search failed: ${(e as Error).message}`
                    }
                }),
        }),
        download: tool({
            description: 'Download a URL into your workspace as a file (binary-safe). Use for assets you want to process locally.',
            inputSchema: z.object({ url: publicHttpUrl, path: z.string().describe('Workspace-relative destination path') }),
            execute: async ({ url, path }, { abortSignal }) =>
                withHostBreaker(breaker, hostsOfUrl(url), async (): Promise<HostAttempt> => {
                    const runSignal = ctx.abortSignal ?? abortSignal
                    const signal = deadlineSignal(fetchTimeoutMs, runSignal)
                    let res: Response
                    try {
                        res = await fetchPublic(url, { headers: USER_AGENT, signal }, { maxRedirects: MAX_REDIRECTS })
                    } catch (e) {
                        if (runSignal?.aborted) throw e
                        if (e instanceof NonPublicHostError) return refusal('Download', e, url)
                        return { text: `Download failed: ${failureReason(e, signal, fetchTimeoutMs)} (${url})`, failed: true }
                    }
                    if (!res.ok) return { text: `Download failed: [${res.status}] ${url}`, failed: isFailureStatus(res.status) }
                    const tooLarge = { text: 'Download too large (limit 50MB)', failed: false }
                    if (announcesMoreThan(res, MAX_DOWNLOAD_BYTES)) {
                        if (res.body) bestEffort(res.body.cancel(), 'discard a download past its limit')
                        return tooLarge
                    }
                    const buffer = res.body ? await readCapped(res.body, MAX_DOWNLOAD_BYTES) : new Uint8Array()
                    if (!buffer) return tooLarge
                    const target = await resolveInWorkspace(id, path)
                    await mkdir(dirname(target), { recursive: true })
                    await writeFile(target, buffer)
                    return { text: `Downloaded ${buffer.byteLength} bytes to ${path}`, failed: false }
                }),
        }),
    }
}
