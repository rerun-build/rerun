import { num, requireStr } from './args'

export const GRAPH_VERSION = 'v27.0'
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`
export const GRAPH_VIDEO_BASE = `https://graph-video.facebook.com/${GRAPH_VERSION}`
const REEL_UPLOAD_BASE = `https://rupload.facebook.com/video-upload/${GRAPH_VERSION}`
export const MAX_PAGE_SIZE = 100

type GraphError = { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } }

async function readGraphResponse(res: Response): Promise<Record<string, unknown>> {
    const text = await res.text()
    const data = (text ? JSON.parse(text) : {}) as Record<string, unknown> & GraphError
    if (!res.ok || data.error) {
        const message = data.error?.error_user_msg ?? data.error?.message ?? res.statusText
        const code = data.error?.code ? ` (code ${data.error.code})` : ''
        throw new Error(`Facebook API ${res.status}${code}: ${message}`)
    }
    return typeof data === 'object' && !Array.isArray(data) ? data : { result: data }
}

export async function graph(token: string, method: string, path: string, params: Record<string, string | number | boolean | undefined> = {}, base = GRAPH_BASE): Promise<Record<string, unknown>> {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) search.set(key, String(value))
    }
    const isRead = method === 'GET' || method === 'DELETE'
    const qs = isRead ? `?${search.toString()}` : ''
    const res = await fetch(`${base}${path}${qs}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(isRead ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }) },
        ...(isRead ? {} : { body: search.toString() }),
    })
    return readGraphResponse(res)
}

// A reel is uploaded to its own host, which fetches the hosted file itself when given file_url.
export async function uploadReelFromUrl(pageAccessToken: string, videoId: string, fileUrl: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${REEL_UPLOAD_BASE}/${encodeURIComponent(videoId)}`, {
        method: 'POST',
        headers: { Authorization: `OAuth ${pageAccessToken}`, Accept: 'application/json', file_url: fileUrl },
    })
    return readGraphResponse(res)
}

// The connected token belongs to the business, but Page endpoints only accept the Page's own
// token, which the business token can always read back.
export async function pageToken(token: string, pageId: string): Promise<string> {
    const data = await graph(token, 'GET', `/${encodeURIComponent(pageId)}`, { fields: 'access_token' })
    if (typeof data.access_token !== 'string') throw new Error(`No access to Page ${pageId}. List the connected Pages with facebook_list_pages.`)
    return data.access_token
}

export function id(args: Record<string, unknown>, key: string): string {
    return encodeURIComponent(requireStr(args, key))
}

export function limit(args: Record<string, unknown>): number | undefined {
    const value = num(args, 'limit')
    return value === undefined ? undefined : Math.min(Math.max(1, Math.floor(value)), MAX_PAGE_SIZE)
}

export function unixTime(args: Record<string, unknown>, key: string): number | undefined {
    const raw = args[key]
    if (typeof raw === 'number') return Math.floor(raw)
    if (typeof raw !== 'string' || !raw) return undefined
    const ms = Date.parse(raw)
    if (Number.isNaN(ms)) throw new Error(`${key} must be an ISO 8601 datetime or a Unix timestamp`)
    return Math.floor(ms / 1000)
}
