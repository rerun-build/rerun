import { isWhiteLabel } from '@rerun/contracts'
import { workspaceBrand } from '@/lib/brand/workspace'
import { callerIp } from '@/lib/auth/caller-ip'
import { siteContentType, withUtf8Charset } from '@/lib/files/content-type'
import { cookieTtlMs, openAccessTicket } from '@/lib/published/access-ticket'
import { escapeHtml } from '@/lib/escape-html'
import { injectBadge } from '@/lib/published/badge'
import { answerDataRequest } from '@/lib/published/data-api'
import { injectDataClient } from '@/lib/published/data-client'
import { parseDataGrants } from '@/lib/published/data-grants'
import { claimPasswordTry, normalizedEmail, sendAccessCode, verifyAccessCode } from '@/lib/published/codes'
import {
    accessCookieHeader,
    clearAccessCookieHeaders,
    FRAMED_PARAM,
    frameAncestorsPolicy,
    GATE_EMAIL_PARAM,
    GATE_ERROR_PARAM,
    isHtmlContentType,
    isSecureRequest,
    loadPublished,
    loadWorkspaceBrand,
    mayOpenWithCookies,
    previewImageUrl,
    RESERVED_PREFIX,
    safeNextPath,
    type GateError,
    type PublishedEntry,
} from '@/lib/published/gate'
import { localPublishHost, rendersAsPage } from '@/lib/published/host'
import { publishedSlugOfHost } from '@/lib/brand/site'
import { requestHost } from '@/lib/request-host'
import { injectPreviewMeta } from '@/lib/published/meta'
import { publishedOgImage } from '@/lib/published/og-image'
import { verifyPassword } from '@/lib/published/password'
import { resolveSitePath, siteObjectKey } from '@/lib/published/site-path'
import { publishedNotFound, PUBLISHED_HEADERS, streamPublished, streamPublishedFile, unservedFile, WAITING_REFRESH_SECONDS } from '@/lib/published/respond'
import { readForVisitor, readInPassing, type Unserved } from '@/lib/published/source'
import { safeSharp } from '@/lib/images/safe-sharp'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { getTranslations } from 'next-intl/server'

// What `<slug>.rerun.site` serves, reached only through the host rewrite in proxy.ts: the site's
// files once the visitor may open the link, and the reserved `/__rerun/` paths (the gate's forms,
// the raw file, the preview image). The bytes live on the machine of the workspace
// (lib/published/source.ts) and only ever leave it through here, after the same access check the
// proxy made.
export const dynamic = 'force-dynamic'

const OG_CACHE_CONTROL = 'public, max-age=300'

type Params = { params: Promise<{ slug: string; path?: string[] }> }

// The proxy only lets a page through on its own host (publishedHost), so the host asked is the page's.
function originOf(request: Request): string {
    const host = requestHost(request.headers)
    return host ? `${isSecureRequest(request) ? 'https' : 'http'}://${host}` : new URL(request.url).origin
}

function seeOther(location: string, ...cookies: string[]): Response {
    const headers = new Headers({ ...PUBLISHED_HEADERS, Location: location, 'Cache-Control': 'no-store' })
    for (const cookie of cookies) headers.append('Set-Cookie', cookie)
    return new Response(null, { status: 303, headers })
}

function backToGate(request: Request, next: string, params: { error?: GateError; email?: string }): Response {
    const url = new URL(next, originOf(request))
    if (params.error) url.searchParams.set(GATE_ERROR_PARAM, params.error)
    if (params.email) url.searchParams.set(GATE_EMAIL_PARAM, params.email)
    return seeOther(url.toString())
}

function intoPage(request: Request, next: string, entry: PublishedEntry, grant: 'member' | 'password' | 'invite' | 'shot', sub: string): Response {
    const secure = isSecureRequest(request)
    const cookie = accessCookieHeader(entry, grant, sub, secure, Math.floor(cookieTtlMs(grant) / 1000))
    return seeOther(new URL(next, originOf(request)).toString(), cookie)
}

async function previewMetaFor(entry: PublishedEntry, request: Request) {
    const [brand, { data: agent }, t] = await Promise.all([
        loadWorkspaceBrand(entry.workspace_id),
        selectMaybeSingle(createServiceRoleClient(), 'agents', ['name'] as const, { id: entry.agent_id }),
        getTranslations('publicPages.publishedView'),
    ])
    return {
        title: entry.title ?? t('untitled'),
        description: agent?.name ? t('publishedBy', { agent: agent.name, workspace: brand.name }) : t('publishedByUnknown', { workspace: brand.name }),
        image: previewImageUrl(entry, originOf(request)),
        url: `${originOf(request)}/`,
    }
}

// What a visitor sees in place of a page: the gate's screen for that state, in a frame, so the address
// stays the page's own. While the machine is away the page asks again on its own, on a refresh rather
// than a redirect for the reason `intoFramedPage` gives.
async function unservedPage(entry: PublishedEntry, state: Unserved): Promise<Response> {
    const waiting = state === 'waiting'
    const headers = new Headers({ ...PUBLISHED_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    if (waiting) headers.set('Retry-After', String(WAITING_REFRESH_SECONDS))
    const framing = await frameAncestorsPolicy(entry)
    if (framing) headers.set('Content-Security-Policy', framing)
    const t = await getTranslations(waiting ? 'publicPages.waiting' : 'publicPages.unavailable')
    const title = escapeHtml(t('title'))
    const refresh = waiting ? `<meta http-equiv="refresh" content="${WAITING_REFRESH_SECONDS}">` : ''
    const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh}<title>${title}</title><style>iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style><iframe src="${RESERVED_PREFIX}${state}" title="${title}"></iframe>`
    return new Response(page, { status: waiting ? 503 : 404, headers })
}

// A site's image or script is asked for by its page. Opened on its own, it is a page to its visitor.
function opensAsPage(request: Request, html: boolean): boolean {
    const destination = request.headers.get('sec-fetch-dest')
    return destination ? ['document', 'iframe', 'frame'].includes(destination) : html
}

async function serveObject(entry: PublishedEntry, request: Request, key: string, contentType: string): Promise<Response> {
    if (!isHtmlContentType(contentType)) {
        const answer = await streamPublished(entry, request, key, contentType)
        if (!opensAsPage(request, false)) return answer
        if (answer.status === 503) return unservedPage(entry, 'waiting')
        return answer.status === 404 ? unservedPage(entry, 'unavailable') : answer
    }

    const read = await readForVisitor(entry, key)
    if (read.state !== 'ok') return opensAsPage(request, true) ? unservedPage(entry, read.state) : unservedFile(read.state)
    // A page is read whole: the badge, the data client and the preview are written into it.
    const source = await read.response.text()
    let page = isWhiteLabel(await workspaceBrand(entry.workspace_id)) ? source : injectBadge(source, entry.slug)
    if (parseDataGrants(entry.data_tables).length > 0) page = injectDataClient(page)
    if (entry.access === 'public') page = injectPreviewMeta(page, await previewMetaFor(entry, request))
    // Fresh every time: who may open it can change from one request to the next.
    return new Response(page, { headers: { ...PUBLISHED_HEADERS, 'Content-Type': contentType, 'Cache-Control': 'private, no-cache' } })
}

async function serveContent(entry: PublishedEntry, request: Request, path: string[]): Promise<Response> {
    if (entry.kind === 'site') {
        const files = entry.files ?? []
        const index = resolveSitePath(path, files)
        if (index === null) return publishedNotFound()
        return serveObject(entry, request, siteObjectKey(entry.storage_key, index), siteContentType(files[index]))
    }
    if (path.length > 0) return publishedNotFound()
    return serveObject(entry, request, entry.storage_key, withUtf8Charset(entry.content_type))
}

// The viewer's own fetches (pdf.js above all) stay on this origin.
async function serveRaw(entry: PublishedEntry, request: Request): Promise<Response> {
    if (entry.kind === 'site') return publishedNotFound()
    return streamPublishedFile(entry, request, { download: new URL(request.url).searchParams.has('download') })
}

async function thumbnailDataUrl(entry: PublishedEntry): Promise<string | null> {
    const image = entry.thumbnail_key && (await readInPassing(entry, entry.thumbnail_key))
    return image ? `data:image/png;base64,${image.toString('base64')}` : null
}

// Satori only draws raster images it can fetch: a workspace logo is re-encoded to PNG, and left out
// when that fails.
async function logoDataUrl(url: string | null): Promise<string | null> {
    if (!url) return null
    try {
        const res = await fetch(url)
        if (!res.ok) return null
        const png = await (await safeSharp(Buffer.from(await res.arrayBuffer()))).resize(80, 80, { fit: 'cover' }).png().toBuffer()
        return `data:image/png;base64,${png.toString('base64')}`
    } catch {
        return null
    }
}

async function serveOgImage(entry: PublishedEntry): Promise<Response> {
    const locked = entry.access !== 'public'
    const [brand, product, { data: agent }, thumbnail, t] = await Promise.all([
        loadWorkspaceBrand(entry.workspace_id),
        workspaceBrand(entry.workspace_id),
        selectMaybeSingle(createServiceRoleClient(), 'agents', ['name'] as const, { id: entry.agent_id }),
        locked ? null : thumbnailDataUrl(entry),
        getTranslations('publicPages.publishedView'),
    ])
    const image = await publishedOgImage({
        locked,
        title: entry.title ?? t('untitled'),
        workspaceName: brand.name,
        workspaceIconUrl: await logoDataUrl(brand.iconUrl),
        coworkerName: agent?.name ?? null,
        thumbnailDataUrl: thumbnail,
        unsigned: isWhiteLabel(product),
    })
    const headers = new Headers(image.headers)
    headers.set('Cache-Control', OG_CACHE_CONTROL)
    return new Response(image.body, { status: 200, headers })
}

// Shown inside the app, the page takes its cookie on a page of its own rather than on a redirect:
// Safari drops a partitioned cookie set in the middle of a chain of cross-site redirects. A ticket
// refused there gets the same page and no cookie, never a redirect: desktop builds shipped before
// the fix of RER-948 hand a frame's redirect to the system's browser, and the chat reloads its
// frames with tickets long run out.
async function intoFramedPage(entry: PublishedEntry, request: Request, next: string, cookie: string | null): Promise<Response> {
    const location = new URL(next, originOf(request)).toString()
    const headers = new Headers({ ...PUBLISHED_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    if (cookie) headers.append('Set-Cookie', cookie)
    const framing = await frameAncestorsPolicy(entry)
    if (framing) headers.set('Content-Security-Policy', framing)
    const target = escapeHtml(location)
    return new Response(`<!doctype html><meta http-equiv="refresh" content="0;url=${target}"><a href="${target}">${escapeHtml(entry.title ?? entry.slug)}</a>`, { headers })
}

// A member's round trip through the app, or the capture service, lands here with a ticket minted a
// minute ago for this link and this access version, and leaves with the cookie.
async function redeemTicket(entry: PublishedEntry, request: Request): Promise<Response> {
    const url = new URL(request.url)
    const next = safeNextPath(url.searchParams.get('next'))
    const ticket = openAccessTicket(url.searchParams.get('ticket'), entry.slug)
    const framed = url.searchParams.get(FRAMED_PARAM) === '1'
    if (!ticket || ticket.v !== entry.access_version) return framed ? intoFramedPage(entry, request, next, null) : seeOther(new URL(next, originOf(request)).toString())
    const secureContext = isSecureRequest(request) || localPublishHost() !== null
    if (framed && ticket.grant === 'member' && secureContext) {
        const cookie = accessCookieHeader(entry, ticket.grant, ticket.sub, isSecureRequest(request), Math.floor(cookieTtlMs(ticket.grant) / 1000), true)
        return intoFramedPage(entry, request, next, cookie)
    }
    return intoPage(request, next, entry, ticket.grant, ticket.sub)
}

async function formOf(request: Request): Promise<FormData | null> {
    try {
        return await request.formData()
    } catch {
        return null
    }
}

async function checkPassword(entry: PublishedEntry, request: Request): Promise<Response> {
    const form = await formOf(request)
    const next = safeNextPath(form?.get('next')?.toString())
    if (entry.access !== 'password') return seeOther(new URL(next, originOf(request)).toString())
    if (!(await claimPasswordTry(entry.slug, callerIp(request.headers)))) return backToGate(request, next, { error: 'limited' })
    const password = form?.get('password')?.toString() ?? ''
    if (!(await verifyPassword(password, entry.password_hash))) return backToGate(request, next, { error: 'password' })
    return intoPage(request, next, entry, 'password', 'password')
}

async function sendCode(entry: PublishedEntry, request: Request): Promise<Response> {
    const form = await formOf(request)
    const next = safeNextPath(form?.get('next')?.toString())
    const email = normalizedEmail(form?.get('email')?.toString())
    if (!email) return backToGate(request, next, { error: 'email' })
    const outcome = await sendAccessCode(entry, email, callerIp(request.headers))
    return backToGate(request, next, { email, error: outcome === 'limited' ? 'limited' : undefined })
}

async function checkCode(entry: PublishedEntry, request: Request): Promise<Response> {
    const form = await formOf(request)
    const next = safeNextPath(form?.get('next')?.toString())
    const email = normalizedEmail(form?.get('email')?.toString())
    if (!email) return backToGate(request, next, { error: 'email' })
    const outcome = await verifyAccessCode(entry, email, form?.get('code')?.toString() ?? '', callerIp(request.headers))
    if (outcome !== 'ok') return backToGate(request, next, { email, error: outcome === 'limited' ? 'limited' : 'code' })
    return intoPage(request, next, entry, 'invite', email)
}

// Reachable on the app host by its internal path too, where agent HTML must never run.
async function resolve(request: Request, { params }: Params): Promise<{ entry: PublishedEntry | null; slug: string; path: string[] } | null> {
    const { slug, path = [] } = await params
    if ((await publishedSlugOfHost(requestHost(request.headers))) !== slug) return null
    return { entry: await loadPublished(slug), slug, path }
}

function reserved(path: string[]): string | null {
    return path[0] === '__rerun' ? path.slice(1).join('/') : null
}

function isDataPath(path: string[]): boolean {
    return path[0] === '__rerun' && path[1] === 'data'
}

async function mayOpenRequest(entry: PublishedEntry, request: Request): Promise<boolean> {
    return await mayOpenWithCookies(entry, request.headers.get('cookie'), isSecureRequest(request))
}

// Only a page or a site runs the script that reads its tables: any other file has no data to serve.
async function answerData(entry: PublishedEntry, request: Request, path: string[]): Promise<Response> {
    if (!rendersAsPage(entry.kind, entry.content_type) || !(await mayOpenRequest(entry, request))) return publishedNotFound()
    return answerDataRequest(entry, request, path.slice(2), originOf(request))
}

export async function GET(request: Request, context: Params): Promise<Response> {
    const target = await resolve(request, context)
    if (!target) return publishedNotFound()
    const { entry, path } = target
    const action = reserved(path)

    if (action === 'logout') return seeOther(new URL('/', originOf(request)).toString(), ...clearAccessCookieHeaders(isSecureRequest(request)))
    if (!entry) return publishedNotFound()
    if (action === 'og.png') return serveOgImage(entry)
    if (action === 'auth') return redeemTicket(entry, request)

    if (isDataPath(path)) return answerData(entry, request, path)
    if (!(await mayOpenRequest(entry, request))) return publishedNotFound()
    if (action === 'raw') return serveRaw(entry, request)
    if (action !== null) return publishedNotFound()
    return serveContent(entry, request, path)
}

export async function POST(request: Request, context: Params): Promise<Response> {
    const target = await resolve(request, context)
    if (!target?.entry) return publishedNotFound()
    if (isDataPath(target.path)) return answerData(target.entry, request, target.path)
    switch (reserved(target.path)) {
        case 'password':
            return checkPassword(target.entry, request)
        case 'code/send':
            return sendCode(target.entry, request)
        case 'code/verify':
            return checkCode(target.entry, request)
        default:
            return publishedNotFound()
    }
}

export async function PATCH(request: Request, context: Params): Promise<Response> {
    const target = await resolve(request, context)
    if (!target?.entry || !isDataPath(target.path)) return publishedNotFound()
    return answerData(target.entry, request, target.path)
}
