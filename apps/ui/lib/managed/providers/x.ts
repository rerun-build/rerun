import { isRecord } from '@rerun/contracts'
import type { ManagedProvider, ManagedTool } from '../types'
import { requireStr, str, strList } from './args'
import { pageSize, xPricing } from './x-pricing'

// The X API through Rerun's own X app (OAuth 2.0 with PKCE, a confidential client). Rerun pays X per
// call and bills it on the workspace's Rerun credit (`xPricing`). Public X data stays with paid data,
// cheaper for it: this connection is the user's own account, what it posts, its mentions and messages.
// `RERUN_X_API_URL` points the whole of it (sign-in included) at a test double.
const X_API = process.env.RERUN_X_API_URL ?? 'https://api.x.com'
const X_AUTHORIZE = process.env.RERUN_X_API_URL ? `${process.env.RERUN_X_API_URL}/i/oauth2/authorize` : 'https://x.com/i/oauth2/authorize'

const X_MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

const POST_FIELDS = 'created_at,public_metrics,conversation_id,in_reply_to_user_id,author_id,referenced_tweets'
const USER_FIELDS = 'username,name,description,public_metrics,verified,created_at'
const DM_FIELDS = 'created_at,sender_id,text,dm_conversation_id,attachments'

// X explains a refusal in `detail` and `title`, or in `errors[]`. A depleted credit, a spend cap or the
// app's monthly cap (`credits-depleted`, `spend-cap-reached`, `usage-capped`) is Rerun's, not the user's.
function xError(status: number, data: Record<string, unknown>): Error {
    const type = typeof data.type === 'string' ? data.type : ''
    if (/credits-depleted|spend-cap-reached|usage-capped/.test(type)) return new Error(`X API ${status}: Rerun's X access is paused for now (${type.split('/').pop()}). Tell the user to try again later; this is not about their account.`)
    if (status === 429) return new Error('X API 429: too many requests to X for now. Wait a few minutes before trying again, and do not retry in a loop.')
    const first = Array.isArray(data.errors) && isRecord(data.errors[0]) ? data.errors[0] : null
    const message = [data.detail, data.title, first?.message, first?.detail].find(value => typeof value === 'string' && value)
    return new Error(`X API ${status}: ${typeof message === 'string' ? message : 'request refused'}`)
}

async function xApi(accessToken: string, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${X_API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const text = await res.text()
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    if (!res.ok) throw xError(res.status, data)
    return data
}

function query(params: Record<string, string | number | undefined>): string {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value))
    const qs = search.toString()
    return qs ? `?${qs}` : ''
}

const idPath = (args: Record<string, unknown>, key: string) => encodeURIComponent(requireStr(args, key))

async function myId(accessToken: string): Promise<string> {
    const me = await xApi(accessToken, 'GET', '/2/users/me')
    const id = isRecord(me.data) ? me.data.id : undefined
    if (typeof id !== 'string') throw new Error('X did not say which account is connected')
    return id
}

// The image is fetched by the hub, so a file the coworker published (rerun_hub_publish_file's fileUrl)
// or any public image works. X takes it as a one-shot upload, then the post names its id.
async function uploadImage(accessToken: string, url: string): Promise<string> {
    if (!/^https:\/\//i.test(url)) throw new Error(`imageUrls takes https addresses only: ${url}`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Could not download the image ${url} (${res.status})`)
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!IMAGE_TYPES.includes(type)) throw new Error(`${url} is not an image X takes (${type || 'unknown type'}): use JPEG, PNG, WEBP or GIF`)
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`${url} weighs more than the 5 MB X takes for an image`)
    const form = new FormData()
    form.set('media', new Blob([bytes], { type }))
    form.set('media_category', 'tweet_image')
    const upload = await fetch(`${X_API}/2/media/upload`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, body: form })
    const text = await upload.text()
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    if (!upload.ok) throw xError(upload.status, data)
    const id = isRecord(data.data) ? data.data.id : undefined
    if (typeof id !== 'string') throw new Error('X took the image but gave no media id')
    return id
}

const POST_ID = { type: 'string', description: 'The id of a post, as returned by the other x_ tools or read from its URL (x.com/<user>/status/<id>).' }
const MAX_RESULTS = { type: 'number', description: 'How many to return, 5 to 100 (default 10). Each one is billed: ask for what you need.' }
const SINCE_ID = { type: 'string', description: 'Only what is newer than this post id: pass the newest id you already read, so nothing is billed twice.' }
const PAGINATION = { type: 'string', description: 'meta.next_token of the previous result, for the next page.' }

const READS = { readOnlyHint: true }
const WRITES = { readOnlyHint: false }

const tools: ManagedTool[] = [
    {
        name: 'x_get_me',
        description: 'Get the connected X account: id, @username, name, bio and follower counts. Use it to confirm which account you act as.',
        inputSchema: { type: 'object', properties: {} },
        annotations: READS,
        execute: async (_args, token) => xApi(token, 'GET', `/2/users/me${query({ 'user.fields': USER_FIELDS })}`),
    },
    {
        name: 'x_get_user',
        description: 'Look up an X account by its @username: its id (needed to send it a message), name, bio and follower counts.',
        inputSchema: { type: 'object', properties: { username: { type: 'string', description: 'The @username, with or without the @.' } }, required: ['username'] },
        annotations: READS,
        execute: async (args, token) => xApi(token, 'GET', `/2/users/by/username/${encodeURIComponent(requireStr(args, 'username').replace(/^@/, ''))}${query({ 'user.fields': USER_FIELDS })}`),
    },
    {
        name: 'x_get_post',
        description: 'Read one post: its text, author, date, metrics and the posts it answers or quotes.',
        inputSchema: { type: 'object', properties: { postId: POST_ID }, required: ['postId'] },
        annotations: READS,
        execute: async (args, token) => xApi(token, 'GET', `/2/tweets/${idPath(args, 'postId')}${query({ 'post.fields': POST_FIELDS })}`),
    },
    {
        name: 'x_list_my_posts',
        description: "List the connected account's own posts, newest first, with their metrics.",
        inputSchema: { type: 'object', properties: { maxResults: MAX_RESULTS, sinceId: SINCE_ID, paginationToken: PAGINATION } },
        annotations: READS,
        execute: async (args, token) =>
            xApi(token, 'GET', `/2/users/${await myId(token)}/tweets${query({ max_results: pageSize(args), since_id: str(args, 'sinceId'), pagination_token: str(args, 'paginationToken'), 'post.fields': POST_FIELDS })}`),
    },
    {
        name: 'x_list_mentions',
        description: 'List the posts that mention the connected account, newest first, with their authors (includes.users). Pass sinceId with the newest mention you already read.',
        inputSchema: { type: 'object', properties: { maxResults: MAX_RESULTS, sinceId: SINCE_ID, paginationToken: PAGINATION } },
        annotations: READS,
        execute: async (args, token) =>
            xApi(
                token,
                'GET',
                `/2/users/${await myId(token)}/mentions${query({ max_results: pageSize(args), since_id: str(args, 'sinceId'), pagination_token: str(args, 'paginationToken'), 'post.fields': POST_FIELDS, expansions: 'author_id', 'user.fields': 'username,name' })}`
            ),
    },
    {
        name: 'x_list_dms',
        description: "List the connected account's latest direct messages, sent and received, newest first.",
        inputSchema: { type: 'object', properties: { maxResults: MAX_RESULTS, paginationToken: PAGINATION } },
        annotations: READS,
        execute: async (args, token) => xApi(token, 'GET', `/2/dm_events${query({ max_results: pageSize(args), pagination_token: str(args, 'paginationToken'), event_types: 'MessageCreate', 'dm_event.fields': DM_FIELDS })}`),
    },
    {
        name: 'x_create_post',
        description: `Publish a post on the connected X account, or a reply with replyToPostId. Up to ${X_MAX_IMAGES} images by https URL (a file of the shared folder: its fileUrl from rerun_hub_publish_file). 280 characters unless the account has X Premium. Quoting a post is not available.`,
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'The text of the post, exactly as it will appear.' },
                replyToPostId: { type: 'string', description: 'Answer this post instead of posting on its own.' },
                imageUrls: { type: 'array', items: { type: 'string' }, description: `Up to ${X_MAX_IMAGES} https URLs of JPEG, PNG, WEBP or GIF images, 5 MB each at most.` },
            },
            required: ['text'],
        },
        annotations: WRITES,
        execute: async (args, token) => {
            const images = strList(args, 'imageUrls') ?? []
            if (images.length > X_MAX_IMAGES) throw new Error(`A post takes ${X_MAX_IMAGES} images at most`)
            const mediaIds = []
            for (const url of images) mediaIds.push(await uploadImage(token, url))
            const replyTo = str(args, 'replyToPostId')
            return xApi(token, 'POST', '/2/tweets', {
                text: requireStr(args, 'text'),
                ...(replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : {}),
                ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}),
            })
        },
    },
    {
        name: 'x_delete_post',
        description: 'Delete a post of the connected account. It cannot be undone.',
        inputSchema: { type: 'object', properties: { postId: POST_ID }, required: ['postId'] },
        annotations: WRITES,
        execute: async (args, token) => xApi(token, 'DELETE', `/2/tweets/${idPath(args, 'postId')}`),
    },
    {
        name: 'x_send_dm',
        description: 'Send a direct message from the connected account. The recipient is a user id: find it with x_get_user. X only delivers it if the recipient accepts messages from this account.',
        inputSchema: {
            type: 'object',
            properties: { recipientId: { type: 'string', description: 'The user id of the recipient (x_get_user).' }, text: { type: 'string', description: 'The message, exactly as it will be sent.' } },
            required: ['recipientId', 'text'],
        },
        annotations: WRITES,
        execute: async (args, token) => xApi(token, 'POST', `/2/dm_conversations/with/${idPath(args, 'recipientId')}/messages`, { text: requireStr(args, 'text') }),
    },
]

export const xProvider: ManagedProvider = {
    id: 'x',
    label: 'X',
    oauth: {
        authorizationEndpoint: X_AUTHORIZE,
        tokenEndpoint: `${X_API}/2/oauth2/token`,
        scopes: ['tweet.read', 'tweet.write', 'users.read', 'dm.read', 'dm.write', 'media', 'offline.access'],
        clientIdEnv: 'RERUN_X_CLIENT_ID',
        clientSecretEnv: 'RERUN_X_CLIENT_SECRET',
        tokenAuthMethod: 'client_secret_basic',
        accountEmail: async accessToken => {
            const me = await xApi(accessToken, 'GET', '/2/users/me')
            return isRecord(me.data) && typeof me.data.username === 'string' ? `@${me.data.username}` : undefined
        },
    },
    tools,
    pricing: xPricing,
    serviceSlug: 'x',
}
