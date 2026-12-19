import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildManagedAuthorizeUrl } from '../oauth'
import { getTool } from '../types'
import { facebookProvider } from './facebook'

type Call = { url: URL; method: string; auth: string | null; headers: Headers; body: URLSearchParams }

function stubGraph(answer: (call: Call) => unknown): Call[] {
    const calls: Call[] = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit) => {
            const headers = new Headers(init.headers)
            const call = { url: new URL(input), method: init.method ?? 'GET', auth: headers.get('authorization'), headers, body: new URLSearchParams((init.body as string) ?? '') }
            calls.push(call)
            const payload = answer(call)
            const status = payload && typeof payload === 'object' && 'error' in payload ? 400 : 200
            return new Response(JSON.stringify(payload), { status })
        })
    )
    return calls
}

function pageTokenOr(call: Call, payload: unknown): unknown {
    return call.url.searchParams.get('fields') === 'access_token' ? { id: 'p1', access_token: 'page-token' } : payload
}

function tool(name: string) {
    const found = getTool(facebookProvider, name)
    if (!found) throw new Error(`no tool ${name}`)
    return found
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('facebook provider oauth', () => {
    it('asks Facebook Login for Business for its configuration instead of scopes', () => {
        const ctx = { verifier: 'v', agentId: 'a', key: 'facebook', provider: 'facebook', serverName: 'facebook', redirectUri: 'https://app.rerun.build/api/oauth/managed/facebook/callback' }
        const url = new URL(buildManagedAuthorizeUrl(facebookProvider.oauth, 'app-id', ctx, 'chal', 'st'))
        expect(url.hostname).toBe('www.facebook.com')
        expect(url.searchParams.has('scope')).toBe(false)
        expect(url.searchParams.get('config_id')).toBeTruthy()
        expect(url.searchParams.get('response_type')).toBe('code')
    })

    it('labels the connection with the shared Pages', async () => {
        stubGraph(() => ({ data: [{ name: 'Rerun AI' }, { name: 'Atelier Nord' }] }))
        await expect(facebookProvider.oauth.accountEmail?.('business-token')).resolves.toBe('Rerun AI, Atelier Nord')
    })
})

describe('facebook tools', () => {
    it('sends a private reply to the author of a comment through the Page messages', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { recipient_id: 'u1', message_id: 'm1' }))
        const result = await tool('facebook_send_private_reply').execute({ pageId: 'p1', commentId: 'p1_42_c1', message: 'Your PDF: https://x/ai.pdf' }, 't')
        const send = calls[1]
        expect(send.auth).toBe('Bearer page-token')
        expect(send.method).toBe('POST')
        expect(send.url.pathname.endsWith('/p1/messages')).toBe(true)
        expect(JSON.parse(send.body.get('recipient') ?? '')).toEqual({ comment_id: 'p1_42_c1' })
        expect(JSON.parse(send.body.get('message') ?? '')).toEqual({ text: 'Your PDF: https://x/ai.pdf' })
        expect(result).toEqual({ recipient_id: 'u1', message_id: 'm1' })
    })

    it('refuses a private reply without a message', async () => {
        await expect(tool('facebook_send_private_reply').execute({ pageId: 'p1', commentId: 'c1', message: '' }, 't')).rejects.toThrow('message')
    })

    it('asks to reconnect Facebook when the Page cannot send Messenger messages', async () => {
        stubGraph(call => pageTokenOr(call, { error: { message: '(#230) Requires pages_messaging permission to manage the object', code: 230 } }))
        await expect(tool('facebook_send_private_reply').execute({ pageId: 'p1', commentId: 'c1', message: 'hi' }, 't')).rejects.toThrow('reconnect Facebook')
    })

    it('keeps the Graph error of a private reply Facebook refuses for another reason', async () => {
        stubGraph(call => pageTokenOr(call, { error: { message: '(#10901) Activity replying time expired', code: 10901 } }))
        await expect(tool('facebook_send_private_reply').execute({ pageId: 'p1', commentId: 'c1', message: 'hi' }, 't')).rejects.toThrow('(code 10901): (#10901) Activity replying time expired')
    })

    it('asks for can_reply_privately only when the coworker wants to answer in private', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { data: [] }))
        await tool('facebook_list_comments').execute({ pageId: 'p1', objectId: 'p1_42' }, 't')
        await tool('facebook_list_comments').execute({ pageId: 'p1', objectId: 'p1_42', privateReplies: true }, 't')
        const lists = calls.filter(c => c.url.pathname.endsWith('/p1_42/comments')).map(c => c.url.searchParams.get('fields') ?? '')
        expect(lists[0]).not.toContain('can_reply_privately')
        expect(lists[1].endsWith(',can_reply_privately')).toBe(true)
    })

    it('calls Page endpoints with the Page token read back from the business token', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { data: [] }))
        await tool('facebook_list_posts').execute({ pageId: 'p1', limit: 500 }, 'business-token')
        expect(calls[0].auth).toBe('Bearer business-token')
        expect(calls[0].url.pathname.endsWith('/p1')).toBe(true)
        expect(calls[1].auth).toBe('Bearer page-token')
        expect(calls[1].url.pathname.endsWith('/p1/posts')).toBe(true)
        expect(calls[1].url.searchParams.get('limit')).toBe('100')
    })

    it('tells the coworker to list the Pages when one was not shared', async () => {
        stubGraph(() => ({ id: 'p9' }))
        await expect(tool('facebook_get_page').execute({ pageId: 'p9' }, 'business-token')).rejects.toThrow('facebook_list_pages')
    })

    it('surfaces the Graph error message and code', async () => {
        stubGraph(call => pageTokenOr(call, { error: { message: 'Invalid parameter', code: 100 } }))
        await expect(tool('facebook_create_post').execute({ pageId: 'p1', message: 'hi' }, 't')).rejects.toThrow('Facebook API 400 (code 100): Invalid parameter')
    })

    it('schedules instead of publishing when scheduledAt is given', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { id: 'p1_42' }))
        await tool('facebook_create_post').execute({ pageId: 'p1', message: 'Launch', scheduledAt: '2026-11-02T09:00:00Z' }, 't')
        const post = calls[1]
        expect(post.method).toBe('POST')
        expect(post.body.get('message')).toBe('Launch')
        expect(post.body.get('published')).toBe('false')
        expect(post.body.get('scheduled_publish_time')).toBe(String(Date.parse('2026-11-02T09:00:00Z') / 1000))
    })

    it('rejects a schedule it cannot read', async () => {
        stubGraph(call => pageTokenOr(call, {}))
        await expect(tool('facebook_create_post').execute({ pageId: 'p1', message: 'x', scheduledAt: 'next week' }, 't')).rejects.toThrow('scheduledAt must be')
    })

    it('uploads each photo unpublished, then attaches them to one post', async () => {
        let photo = 0
        const calls = stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/photos') ? { id: `ph${++photo}` } : { id: 'p1_7' }))
        await tool('facebook_create_multi_photo_post').execute({ pageId: 'p1', imageUrls: ['https://x/a.jpg', 'https://x/b.jpg'], message: 'Two' }, 't')
        const uploads = calls.filter(c => c.url.pathname.endsWith('/photos'))
        expect(uploads.map(c => c.body.get('published'))).toEqual(['false', 'false'])
        const feed = calls.find(c => c.url.pathname.endsWith('/feed'))
        expect(feed?.body.get('attached_media[0]')).toBe('{"media_fbid":"ph1"}')
        expect(feed?.body.get('attached_media[1]')).toBe('{"media_fbid":"ph2"}')
    })

    it('refuses a multi-photo post with a single photo', async () => {
        await expect(tool('facebook_create_multi_photo_post').execute({ pageId: 'p1', imageUrls: ['https://x/a.jpg'] }, 't')).rejects.toThrow('between 2 and 10')
    })

    it('hides a comment by default', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { success: true }))
        await tool('facebook_hide_comment').execute({ pageId: 'p1', commentId: 'c1' }, 't')
        expect(calls[1].url.pathname.endsWith('/c1')).toBe(true)
        expect(calls[1].body.get('is_hidden')).toBe('true')
    })

    it('adds each photo to the album', async () => {
        let photo = 0
        const calls = stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/photos') ? { id: `ph${++photo}` } : {}))
        const result = await tool('facebook_add_photos_to_album').execute({ pageId: 'p1', albumId: 'al1', imageUrls: ['https://x/a.jpg', 'https://x/b.jpg'], caption: 'Spring' }, 't')
        const uploads = calls.filter(c => c.url.pathname.endsWith('/al1/photos'))
        expect(uploads.map(c => c.body.get('url'))).toEqual(['https://x/a.jpg', 'https://x/b.jpg'])
        expect(uploads[0].body.get('caption')).toBe('Spring')
        expect(result).toEqual({ albumId: 'al1', photoIds: ['ph1', 'ph2'] })
    })

    it('uploads videos through the video host', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { id: 'v1' }))
        await tool('facebook_create_video_post').execute({ pageId: 'p1', videoUrl: 'https://x/v.mp4' }, 't')
        expect(calls[1].url.hostname).toBe('graph-video.facebook.com')
        expect(calls[1].body.get('file_url')).toBe('https://x/v.mp4')
    })

    it('talks to Graph API v27, the first version that takes the AI label', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { data: [] }))
        await tool('facebook_list_posts').execute({ pageId: 'p1' }, 't')
        expect(calls[1].url.pathname.startsWith('/v27.0/')).toBe(true)
    })

    it('labels a post as made with AI without touching its text', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { success: true }))
        await tool('facebook_update_post').execute({ pageId: 'p1', postId: 'p1_42', isAiGenerated: true }, 't')
        expect(calls[1].url.pathname.endsWith('/p1_42')).toBe(true)
        expect(calls[1].body.get('is_ai_generated')).toBe('true')
        expect(calls[1].body.has('message')).toBe(false)
    })

    it('removes the AI label of a post', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { success: true }))
        await tool('facebook_update_post').execute({ pageId: 'p1', postId: 'p1_42', isAiGenerated: false }, 't')
        expect(calls[1].body.get('is_ai_generated')).toBe('false')
    })

    it('refuses a post edit that changes nothing', async () => {
        await expect(tool('facebook_update_post').execute({ pageId: 'p1', postId: 'p1_42' }, 't')).rejects.toThrow('Pass a message, isAiGenerated, or both')
        await expect(tool('facebook_update_post').execute({ pageId: 'p1', postId: 'p1_42', message: '' }, 't')).rejects.toThrow('Pass a message, isAiGenerated, or both')
    })

    it('leaves the text alone when the message comes empty with the AI label', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { success: true }))
        await tool('facebook_update_post').execute({ pageId: 'p1', postId: 'p1_42', message: '', isAiGenerated: true }, 't')
        expect(calls[1].body.has('message')).toBe(false)
        expect(calls[1].body.get('is_ai_generated')).toBe('true')
    })

    it('labels a new post as made with AI right after creating it', async () => {
        const calls = stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/feed') ? { id: 'p1_42' } : { success: true }))
        const result = await tool('facebook_create_post').execute({ pageId: 'p1', message: 'Launch', scheduledAt: '2026-11-02T09:00:00Z', isAiGenerated: true }, 't')
        expect(calls[1].body.has('is_ai_generated')).toBe(false)
        expect(calls[2].url.pathname.endsWith('/p1_42')).toBe(true)
        expect(calls[2].auth).toBe('Bearer page-token')
        expect(calls[2].body.get('is_ai_generated')).toBe('true')
        expect(result).toEqual({ id: 'p1_42', aiLabel: { applied: true } })
    })

    it('labels the post of a photo, not the photo itself', async () => {
        const calls = stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/photos') ? { id: 'ph1', post_id: 'p1_43' } : { success: true }))
        await tool('facebook_create_photo_post').execute({ pageId: 'p1', imageUrl: 'https://x/a.jpg', isAiGenerated: true }, 't')
        expect(calls[2].url.pathname.endsWith('/p1_43')).toBe(true)
        expect(calls[2].body.get('is_ai_generated')).toBe('true')
    })

    it('points to the scheduled posts when a scheduled photo comes back without its post id', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { id: 'ph1' }))
        const result = await tool('facebook_create_photo_post').execute({ pageId: 'p1', imageUrl: 'https://x/a.jpg', scheduledAt: '2026-11-02T09:00:00Z', isAiGenerated: true }, 't')
        expect(calls).toHaveLength(2)
        expect(result).toEqual({ id: 'ph1', aiLabel: { applied: false, error: expect.stringContaining('facebook_list_scheduled_posts') } })
    })

    it('labels a multi-photo post once it is created', async () => {
        let photo = 0
        const calls = stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/photos') ? { id: `ph${++photo}` } : call.url.pathname.endsWith('/feed') ? { id: 'p1_7' } : { success: true }))
        await tool('facebook_create_multi_photo_post').execute({ pageId: 'p1', imageUrls: ['https://x/a.jpg', 'https://x/b.jpg'], isAiGenerated: true }, 't')
        const label = calls[calls.length - 1]
        expect(label.url.pathname.endsWith('/p1_7')).toBe(true)
        expect(label.body.get('is_ai_generated')).toBe('true')
    })

    it('makes no label call when the post is not made with AI', async () => {
        const calls = stubGraph(call => pageTokenOr(call, { id: 'p1_42' }))
        const result = await tool('facebook_create_post').execute({ pageId: 'p1', message: 'Launch' }, 't')
        expect(calls).toHaveLength(2)
        expect(result).toEqual({ id: 'p1_42' })
    })

    it('keeps the created post when the label fails, so it is not published twice', async () => {
        stubGraph(call => pageTokenOr(call, call.url.pathname.endsWith('/feed') ? { id: 'p1_42' } : { error: { message: 'Unsupported post request', code: 100 } }))
        const result = await tool('facebook_create_post').execute({ pageId: 'p1', message: 'Launch', isAiGenerated: true }, 't')
        expect(result).toEqual({ id: 'p1_42', aiLabel: { applied: false, error: expect.stringContaining('facebook_update_post') } })
    })

    it('publishes a reel labelled as made with AI from a hosted video', async () => {
        const calls = stubGraph(call => {
            if (call.url.hostname === 'rupload.facebook.com') return { success: true }
            if (call.body.get('upload_phase') === 'start') return { video_id: 'v9', upload_url: 'https://rupload.facebook.com/video-upload/v27.0/v9' }
            return pageTokenOr(call, { success: true, post_id: 'p1_99' })
        })
        const result = await tool('facebook_create_reel').execute({ pageId: 'p1', videoUrl: 'https://x/r.mp4', description: 'Behind the scenes', isAiGenerated: true }, 't')
        const [start, upload, finish] = calls.slice(1)
        expect(start.url.pathname.endsWith('/p1/video_reels')).toBe(true)
        expect(upload.url.toString()).toBe('https://rupload.facebook.com/video-upload/v27.0/v9')
        expect(upload.headers.get('authorization')).toBe('OAuth page-token')
        expect(upload.headers.get('file_url')).toBe('https://x/r.mp4')
        expect(finish.body.get('upload_phase')).toBe('finish')
        expect(finish.body.get('video_id')).toBe('v9')
        expect(finish.body.get('video_state')).toBe('PUBLISHED')
        expect(finish.body.get('description')).toBe('Behind the scenes')
        expect(finish.body.get('is_ai_generated')).toBe('true')
        expect(finish.body.has('scheduled_publish_time')).toBe(false)
        expect(result).toEqual({ success: true, post_id: 'p1_99', video_id: 'v9' })
    })

    it('schedules a reel', async () => {
        const calls = stubGraph(call => (call.body.get('upload_phase') === 'start' ? { video_id: 'v9' } : pageTokenOr(call, { success: true })))
        await tool('facebook_create_reel').execute({ pageId: 'p1', videoUrl: 'https://x/r.mp4', scheduledAt: '2026-11-02T09:00:00Z' }, 't')
        const finish = calls[calls.length - 1]
        expect(finish.body.get('video_state')).toBe('SCHEDULED')
        expect(finish.body.get('scheduled_publish_time')).toBe(String(Date.parse('2026-11-02T09:00:00Z') / 1000))
        expect(finish.body.has('is_ai_generated')).toBe(false)
    })
})
