import { errorMessage } from '@rerun/contracts'
import type { ManagedProvider, ManagedTool } from '../types'
import { bool, requireStr, str, strList } from './args'
import { GRAPH_BASE, GRAPH_VERSION, GRAPH_VIDEO_BASE, MAX_PAGE_SIZE, graph, id, limit, pageToken, unixTime, uploadReelFromUrl } from './facebook-graph'

// The Facebook Login for Business configuration on the Rerun app: Pages as assets, the seven
// Pages permissions plus pages_messaging, and a system-user token that never expires. The
// permissions live in the configuration, so the authorize URL carries config_id instead of a scope.
// Until Meta grants pages_messaging advanced access, it is only asked of people with a role on the app.
const LOGIN_CONFIG_ID = '1664481615043702'

const POST_FIELDS = 'id,message,created_time,updated_time,permalink_url,full_picture,status_type,is_published,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)'
const COMMENT_FIELDS = 'id,message,created_time,from,like_count,comment_count,is_hidden,permalink_url,attachment'
// Meta retired the *_impressions metrics in favour of *_media_view; asking for a retired one
// fails the whole call, so the defaults only name metrics checked against the live API.
const DEFAULT_PAGE_METRICS = ['page_media_view', 'page_total_media_view_unique', 'page_follows', 'page_post_engagements']
const DEFAULT_POST_METRICS = ['post_media_view', 'post_total_media_view_unique', 'post_clicks', 'post_reactions_by_type_total']

// Code 10 alone is not enough: Meta also answers it for a private reply sent past its window.
const MESSAGING_DENIED = /pages_messaging|\(code 230\)/

const PAGE_ID = { type: 'string', description: 'The Page id, as returned by facebook_list_pages.' }
const LIMIT = { type: 'number', description: `Items per page (default 25, max ${MAX_PAGE_SIZE}).` }
const AFTER = { type: 'string', description: 'Pagination cursor: paging.cursors.after from the previous result.' }
const SCHEDULE = {
    type: 'string',
    description: 'Publish later instead of now: ISO 8601 datetime (e.g. 2026-11-02T09:00:00+01:00) between 10 minutes and 30 days ahead.',
}
const REEL_SCHEDULE = { ...SCHEDULE, description: 'Publish later instead of now: ISO 8601 datetime (e.g. 2026-11-02T09:00:00+01:00) between 10 minutes and 29 days ahead.' }
const AI_GENERATED = {
    type: 'boolean',
    description: 'true to add Facebook\'s "AI info" label, which Meta requires on realistic images and videos made or edited with AI.',
}

// Facebook takes the label on a post edit only, never on the call that creates the post. A label
// that fails once the post exists is reported instead of thrown, so the post is not published twice.
async function withAiLabel(args: Record<string, unknown>, pageAccessToken: string, created: Record<string, unknown>, postIdKey: 'id' | 'post_id'): Promise<Record<string, unknown>> {
    if (!bool(args, 'isAiGenerated')) return created
    const postId = created[postIdKey]
    if (typeof postId !== 'string') {
        return { ...created, aiLabel: { applied: false, error: 'Facebook returned no post id. Find the post with facebook_list_scheduled_posts (or facebook_list_posts once published), then add the label with facebook_update_post.' } }
    }
    try {
        await graph(pageAccessToken, 'POST', `/${encodeURIComponent(postId)}`, { is_ai_generated: true })
        return { ...created, aiLabel: { applied: true } }
    } catch (error) {
        const message = errorMessage(error)
        return { ...created, aiLabel: { applied: false, error: `${message}. The post was created without the label: add it with facebook_update_post.` } }
    }
}

const tools: ManagedTool[] = [
    {
        name: 'facebook_list_pages',
        description: 'List the Facebook Pages the user shared with Rerun, with their id, name, category and follower count. Every other tool needs a Page id from here.',
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, token) => graph(token, 'GET', '/me/accounts', { fields: 'id,name,category,link,followers_count,fan_count', limit: MAX_PAGE_SIZE }),
    },
    {
        name: 'facebook_get_connected_account',
        description: 'Get the Facebook identity Rerun acts as (id and name). Use it to confirm which account is connected.',
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, token) => graph(token, 'GET', '/me', { fields: 'id,name' }),
    },
    {
        name: 'facebook_get_page',
        description: "Get a Page's public details: name, about, description, category, website, contact info, location, follower count and picture.",
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}`, {
                fields: 'id,name,about,description,category,link,website,phone,emails,location,followers_count,fan_count,picture',
            }),
    },
    {
        name: 'facebook_get_page_insights',
        description: `Read a Page's performance metrics over a period. Default metrics: ${DEFAULT_PAGE_METRICS.join(', ')}. Pass since/until to pick the period (at most 90 days apart).`,
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                metrics: { type: 'array', items: { type: 'string' }, description: `Page Insights metric names. Default ${DEFAULT_PAGE_METRICS.join(', ')}.` },
                period: { type: 'string', enum: ['day', 'week', 'days_28', 'total_over_range'], description: 'Aggregation period. Default day.' },
                since: { type: 'string', description: 'Start of the period, ISO 8601 date or Unix timestamp.' },
                until: { type: 'string', description: 'End of the period, ISO 8601 date or Unix timestamp.' },
            },
            required: ['pageId'],
        },
        execute: async (args, token) => {
            const metrics = strList(args, 'metrics')
            return graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/insights`, {
                metric: (metrics?.length ? metrics : DEFAULT_PAGE_METRICS).join(','),
                period: str(args, 'period') ?? 'day',
                since: unixTime(args, 'since'),
                until: unixTime(args, 'until'),
            })
        },
    },
    {
        name: 'facebook_list_posts',
        description: "List a Page's own published posts, newest first, with their text, link, picture, and reaction, comment and share counts.",
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/posts`, { fields: POST_FIELDS, limit: limit(args), after: str(args, 'after') }),
    },
    {
        name: 'facebook_list_scheduled_posts',
        description: "List a Page's posts scheduled for later, with their planned publish time.",
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/scheduled_posts`, {
                fields: 'id,message,created_time,scheduled_publish_time,permalink_url,full_picture',
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_list_tagged_posts',
        description: 'List posts by other people or Pages that tag or mention this Page.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/tagged`, {
                fields: 'id,message,created_time,from,permalink_url',
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_list_photos',
        description: 'List the photos the Page uploaded, with their caption, link and image URL.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/photos`, {
                type: 'uploaded',
                fields: 'id,name,created_time,link,images',
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_list_videos',
        description: 'List the videos the Page uploaded, with their title, description, length and link.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/videos`, {
                fields: 'id,title,description,created_time,length,permalink_url,picture',
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_list_albums',
        description: "List the Page's photo albums with their name, description and photo count. Facebook does not let apps create albums: a new one is made on Facebook itself.",
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, limit: LIMIT, after: AFTER }, required: ['pageId'] },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'pageId')}/albums`, {
                fields: 'id,name,description,count,created_time,updated_time,link',
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_add_photos_to_album',
        description: 'Add photos to one of the Page albums from public image URLs (1 to 10), with an optional caption on each. The photos are published in the album.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                albumId: { type: 'string', description: 'The album id, as returned by facebook_list_albums.' },
                imageUrls: { type: 'array', items: { type: 'string' }, description: 'Public URLs of the images (JPEG, PNG, GIF, under 4 MB each).' },
                caption: { type: 'string', description: 'The text shown with each photo.' },
            },
            required: ['pageId', 'albumId', 'imageUrls'],
        },
        execute: async (args, token) => {
            const imageUrls = strList(args, 'imageUrls') ?? []
            if (imageUrls.length < 1 || imageUrls.length > 10) throw new Error('imageUrls must hold between 1 and 10 image URLs')
            const accessToken = await pageToken(token, requireStr(args, 'pageId'))
            const photoIds: string[] = []
            for (const url of imageUrls) {
                const photo = await graph(accessToken, 'POST', `/${id(args, 'albumId')}/photos`, { url, caption: str(args, 'caption') })
                photoIds.push(String(photo.id))
            }
            return { albumId: requireStr(args, 'albumId'), photoIds }
        },
    },
    {
        name: 'facebook_get_post',
        description: 'Get one post of the Page with its text, link, picture, and reaction, comment and share counts.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, postId: { type: 'string', description: 'The post id.' } }, required: ['pageId', 'postId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'postId')}`, { fields: POST_FIELDS }),
    },
    {
        name: 'facebook_get_post_insights',
        description: `Read one post's performance. Default metrics: ${DEFAULT_POST_METRICS.join(', ')}.`,
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                postId: { type: 'string', description: 'The post id.' },
                metrics: { type: 'array', items: { type: 'string' }, description: `Post Insights metric names. Default ${DEFAULT_POST_METRICS.join(', ')}.` },
            },
            required: ['pageId', 'postId'],
        },
        execute: async (args, token) => {
            const metrics = strList(args, 'metrics')
            return graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'postId')}/insights`, { metric: (metrics?.length ? metrics : DEFAULT_POST_METRICS).join(',') })
        },
    },
    {
        name: 'facebook_list_reactions',
        description: 'List the reactions on a post or comment, with the total count.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                objectId: { type: 'string', description: 'The post or comment id.' },
                type: { type: 'string', enum: ['LIKE', 'LOVE', 'WOW', 'HAHA', 'SAD', 'ANGRY', 'CARE'], description: 'Only this reaction type.' },
                limit: LIMIT,
                after: AFTER,
            },
            required: ['pageId', 'objectId'],
        },
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'objectId')}/reactions`, {
                summary: 'total_count',
                type: str(args, 'type'),
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_create_post',
        description: 'Publish a text post on the Page, optionally with a link preview. Pass scheduledAt to schedule it instead, isAiGenerated to label it as made with AI. Returns the new post id.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                message: { type: 'string', description: 'The post text.' },
                link: { type: 'string', description: 'A URL to attach as a link preview.' },
                scheduledAt: SCHEDULE,
                isAiGenerated: AI_GENERATED,
            },
            required: ['pageId', 'message'],
        },
        execute: async (args, token) => {
            const scheduledAt = unixTime(args, 'scheduledAt')
            const accessToken = await pageToken(token, requireStr(args, 'pageId'))
            const created = await graph(accessToken, 'POST', `/${id(args, 'pageId')}/feed`, {
                message: requireStr(args, 'message'),
                link: str(args, 'link'),
                ...(scheduledAt ? { published: false, scheduled_publish_time: scheduledAt } : {}),
            })
            return withAiLabel(args, accessToken, created, 'id')
        },
    },
    {
        name: 'facebook_create_photo_post',
        description: 'Publish a photo on the Page from a public image URL, with an optional caption. Pass scheduledAt to schedule it instead, isAiGenerated to label it as made with AI.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                imageUrl: { type: 'string', description: 'Public URL of the image (JPEG, PNG, GIF, under 4 MB).' },
                caption: { type: 'string', description: 'The text shown with the photo.' },
                scheduledAt: SCHEDULE,
                isAiGenerated: AI_GENERATED,
            },
            required: ['pageId', 'imageUrl'],
        },
        execute: async (args, token) => {
            const scheduledAt = unixTime(args, 'scheduledAt')
            const accessToken = await pageToken(token, requireStr(args, 'pageId'))
            const created = await graph(accessToken, 'POST', `/${id(args, 'pageId')}/photos`, {
                url: requireStr(args, 'imageUrl'),
                caption: str(args, 'caption'),
                ...(scheduledAt ? { published: false, scheduled_publish_time: scheduledAt } : {}),
            })
            return withAiLabel(args, accessToken, created, 'post_id')
        },
    },
    {
        name: 'facebook_create_multi_photo_post',
        description: 'Publish one post with several photos (2 to 10) from public image URLs, with an optional text. Pass scheduledAt to schedule it instead, isAiGenerated to label it as made with AI.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                imageUrls: { type: 'array', items: { type: 'string' }, description: 'Public URLs of the images, in display order.' },
                message: { type: 'string', description: 'The post text.' },
                scheduledAt: SCHEDULE,
                isAiGenerated: AI_GENERATED,
            },
            required: ['pageId', 'imageUrls'],
        },
        execute: async (args, token) => {
            const imageUrls = strList(args, 'imageUrls') ?? []
            if (imageUrls.length < 2 || imageUrls.length > 10) throw new Error('imageUrls must hold between 2 and 10 image URLs')
            const pageId = requireStr(args, 'pageId')
            const accessToken = await pageToken(token, pageId)
            const photoIds: string[] = []
            for (const url of imageUrls) {
                const photo = await graph(accessToken, 'POST', `/${encodeURIComponent(pageId)}/photos`, { url, published: false, temporary: true })
                photoIds.push(String(photo.id))
            }
            const scheduledAt = unixTime(args, 'scheduledAt')
            const attached: Record<string, string> = {}
            photoIds.forEach((photoId, index) => {
                attached[`attached_media[${index}]`] = JSON.stringify({ media_fbid: photoId })
            })
            const created = await graph(accessToken, 'POST', `/${encodeURIComponent(pageId)}/feed`, {
                message: str(args, 'message'),
                ...attached,
                ...(scheduledAt ? { published: false, scheduled_publish_time: scheduledAt } : {}),
            })
            return withAiLabel(args, accessToken, created, 'id')
        },
    },
    {
        name: 'facebook_create_video_post',
        description: 'Publish a video on the Page from a public video URL, with an optional title and description. Pass scheduledAt to schedule it instead. For a video made with AI, publish it with facebook_create_reel, which carries the AI label; a video too long or not vertical for a reel goes out here, then gets the label on its post with facebook_update_post.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                videoUrl: { type: 'string', description: 'Public URL of the video file (MP4 recommended).' },
                title: { type: 'string', description: 'The video title.' },
                description: { type: 'string', description: 'The text shown with the video.' },
                scheduledAt: SCHEDULE,
            },
            required: ['pageId', 'videoUrl'],
        },
        execute: async (args, token) => {
            const scheduledAt = unixTime(args, 'scheduledAt')
            return graph(
                await pageToken(token, requireStr(args, 'pageId')),
                'POST',
                `/${id(args, 'pageId')}/videos`,
                {
                    file_url: requireStr(args, 'videoUrl'),
                    title: str(args, 'title'),
                    description: str(args, 'description'),
                    ...(scheduledAt ? { published: false, scheduled_publish_time: scheduledAt } : {}),
                },
                GRAPH_VIDEO_BASE
            )
        },
    },
    {
        name: 'facebook_create_reel',
        description:
            'Publish a reel on the Page from a public video URL (not a Facebook CDN link): a vertical 9:16 MP4 of 3 to 90 seconds, at least 540x960. A video outside these limits is refused as a reel: publish it with facebook_create_video_post instead. Optional description. Pass scheduledAt to schedule it instead, isAiGenerated to label it as made with AI. At most 30 reels a day per Page. Returns the video_id and, once published, the post_id.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                videoUrl: { type: 'string', description: 'Public URL of the video file, which Facebook downloads itself.' },
                description: { type: 'string', description: 'The text shown with the reel.' },
                title: { type: 'string', description: 'The reel title.' },
                scheduledAt: REEL_SCHEDULE,
                isAiGenerated: AI_GENERATED,
            },
            required: ['pageId', 'videoUrl'],
        },
        execute: async (args, token) => {
            const scheduledAt = unixTime(args, 'scheduledAt')
            const videoUrl = requireStr(args, 'videoUrl')
            const accessToken = await pageToken(token, requireStr(args, 'pageId'))
            const started = await graph(accessToken, 'POST', `/${id(args, 'pageId')}/video_reels`, { upload_phase: 'start' })
            const videoId = started.video_id
            if (typeof videoId !== 'string') throw new Error('Facebook returned no video_id when starting the reel upload')
            await uploadReelFromUrl(accessToken, videoId, videoUrl)
            const finished = await graph(accessToken, 'POST', `/${id(args, 'pageId')}/video_reels`, {
                upload_phase: 'finish',
                video_id: videoId,
                video_state: scheduledAt ? 'SCHEDULED' : 'PUBLISHED',
                scheduled_publish_time: scheduledAt,
                description: str(args, 'description'),
                title: str(args, 'title'),
                is_ai_generated: bool(args, 'isAiGenerated'),
            })
            return { ...finished, video_id: videoId }
        },
    },
    {
        name: 'facebook_update_post',
        description: "Edit the text of one of the Page's posts, or add or remove its AI label (isAiGenerated). Facebook does not report the label back when reading a post.",
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                postId: { type: 'string', description: 'The post to edit.' },
                message: { type: 'string', description: 'The new text.' },
                isAiGenerated: { type: 'boolean', description: 'true to add Facebook\'s "AI info" label, false to remove it. Leave it out to keep the label as it is.' },
            },
            required: ['pageId', 'postId'],
        },
        execute: async (args, token) => {
            const message = str(args, 'message') || undefined
            const isAiGenerated = bool(args, 'isAiGenerated')
            if (!message && isAiGenerated === undefined) throw new Error('Pass a message, isAiGenerated, or both')
            return graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'postId')}`, { message, is_ai_generated: isAiGenerated })
        },
    },
    {
        name: 'facebook_publish_scheduled_post',
        description: 'Publish a scheduled post right away instead of waiting for its planned time.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, postId: { type: 'string', description: 'The scheduled post id.' } }, required: ['pageId', 'postId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'postId')}`, { is_published: true }),
    },
    {
        name: 'facebook_reschedule_post',
        description: 'Move a scheduled post to another publish time.',
        inputSchema: {
            type: 'object',
            properties: { pageId: PAGE_ID, postId: { type: 'string', description: 'The scheduled post id.' }, scheduledAt: SCHEDULE },
            required: ['pageId', 'postId', 'scheduledAt'],
        },
        execute: async (args, token) => {
            const scheduledAt = unixTime(args, 'scheduledAt')
            if (!scheduledAt) throw new Error('Missing required argument: scheduledAt')
            return graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'postId')}`, { scheduled_publish_time: scheduledAt })
        },
    },
    {
        name: 'facebook_delete_post',
        description: 'Permanently delete one of the Page posts. Irreversible, so confirm the post with facebook_get_post first.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, postId: { type: 'string', description: 'The post to delete.' } }, required: ['pageId', 'postId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'DELETE', `/${id(args, 'postId')}`),
    },
    {
        name: 'facebook_list_comments',
        description: 'List the comments on a post (or the replies to a comment), with author, text, like count and whether they are hidden.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                objectId: { type: 'string', description: 'The post id, or a comment id to read its replies.' },
                order: { type: 'string', enum: ['chronological', 'reverse_chronological'], description: 'Default chronological.' },
                privateReplies: { type: 'boolean', description: 'true to add can_reply_privately to each comment: whether facebook_send_private_reply can still answer it.' },
                limit: LIMIT,
                after: AFTER,
            },
            required: ['pageId', 'objectId'],
        },
        // can_reply_privately is only asked for on demand: it was checked with a token holding
        // pages_messaging only, and the connections made before it do not hold that permission.
        execute: async (args, token) =>
            graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'objectId')}/comments`, {
                fields: bool(args, 'privateReplies') ? `${COMMENT_FIELDS},can_reply_privately` : COMMENT_FIELDS,
                filter: 'stream',
                summary: 'total_count',
                order: str(args, 'order'),
                limit: limit(args),
                after: str(args, 'after'),
            }),
    },
    {
        name: 'facebook_get_comment',
        description: 'Get one comment with its author, text, like count and replies count.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, commentId: { type: 'string', description: 'The comment id.' } }, required: ['pageId', 'commentId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'GET', `/${id(args, 'commentId')}`, { fields: COMMENT_FIELDS }),
    },
    {
        name: 'facebook_create_comment',
        description: 'Comment as the Page on a post, or reply to a comment by passing its id.',
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                objectId: { type: 'string', description: 'The post id, or the comment id to reply to.' },
                message: { type: 'string', description: 'The comment text.' },
                imageUrl: { type: 'string', description: 'Public URL of an image to attach.' },
            },
            required: ['pageId', 'objectId'],
        },
        execute: async (args, token) => {
            const message = str(args, 'message')
            const imageUrl = str(args, 'imageUrl')
            if (!message && !imageUrl) throw new Error('Pass a message, an imageUrl, or both')
            return graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'objectId')}/comments`, { message, attachment_url: imageUrl })
        },
    },
    {
        name: 'facebook_send_private_reply',
        description:
            "Send a private Messenger message from the Page to the author of a comment on one of the Page posts, e.g. the link promised to everyone who comments a keyword. Send at most one per comment, within 7 days of the comment (Facebook refuses older ones), text only (a link goes in the text). To also answer in public, use facebook_create_comment. Returns the recipient_id and message_id.",
        inputSchema: {
            type: 'object',
            properties: {
                pageId: PAGE_ID,
                commentId: { type: 'string', description: 'The comment whose author receives the message.' },
                message: { type: 'string', description: 'The message text.' },
            },
            required: ['pageId', 'commentId', 'message'],
        },
        execute: async (args, token) => {
            const commentId = requireStr(args, 'commentId')
            const text = requireStr(args, 'message')
            const accessToken = await pageToken(token, requireStr(args, 'pageId'))
            try {
                return await graph(accessToken, 'POST', `/${id(args, 'pageId')}/messages`, {
                    recipient: JSON.stringify({ comment_id: commentId }),
                    message: JSON.stringify({ text }),
                })
            } catch (error) {
                if (error instanceof Error && MESSAGING_DENIED.test(error.message)) {
                    throw new Error(
                        'Facebook does not let this connection send Messenger messages: either Messenger was not allowed when Facebook was connected, or Meta has not opened private replies to this Page yet. Ask the user to reconnect Facebook once and allow Messenger; if it still fails, the message has to be sent by hand from Meta Business Suite.'
                    )
                }
                throw error
            }
        },
    },
    {
        name: 'facebook_update_comment',
        description: 'Edit the text of a comment the Page wrote.',
        inputSchema: {
            type: 'object',
            properties: { pageId: PAGE_ID, commentId: { type: 'string', description: 'The comment to edit.' }, message: { type: 'string', description: 'The new text.' } },
            required: ['pageId', 'commentId', 'message'],
        },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'commentId')}`, { message: requireStr(args, 'message') }),
    },
    {
        name: 'facebook_hide_comment',
        description: "Hide someone else's comment on one of the Page posts (spam, abuse) or show it again. A hidden comment stays visible to its author and their friends only. The Page's own comments cannot be hidden: edit or delete them instead.",
        inputSchema: {
            type: 'object',
            properties: { pageId: PAGE_ID, commentId: { type: 'string', description: 'The comment id.' }, hidden: { type: 'boolean', description: 'true to hide, false to show again. Default true.' } },
            required: ['pageId', 'commentId'],
        },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'commentId')}`, { is_hidden: bool(args, 'hidden') ?? true }),
    },
    {
        name: 'facebook_delete_comment',
        description: 'Permanently delete a comment on one of the Page posts. Irreversible: prefer facebook_hide_comment for moderation.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, commentId: { type: 'string', description: 'The comment to delete.' } }, required: ['pageId', 'commentId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'DELETE', `/${id(args, 'commentId')}`),
    },
    {
        name: 'facebook_like',
        description: 'Like a post or comment as the Page.',
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, objectId: { type: 'string', description: 'The post or comment id.' } }, required: ['pageId', 'objectId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'POST', `/${id(args, 'objectId')}/likes`),
    },
    {
        name: 'facebook_unlike',
        description: "Remove the Page's like from a post or comment.",
        inputSchema: { type: 'object', properties: { pageId: PAGE_ID, objectId: { type: 'string', description: 'The post or comment id.' } }, required: ['pageId', 'objectId'] },
        execute: async (args, token) => graph(await pageToken(token, requireStr(args, 'pageId')), 'DELETE', `/${id(args, 'objectId')}/likes`),
    },
]

export const facebookProvider: ManagedProvider = {
    id: 'facebook',
    label: 'Facebook',
    oauth: {
        authorizationEndpoint: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`,
        tokenEndpoint: `${GRAPH_BASE}/oauth/access_token`,
        scopes: [],
        clientIdEnv: 'RERUN_FACEBOOK_CLIENT_ID',
        clientSecretEnv: 'RERUN_FACEBOOK_CLIENT_SECRET',
        authorizeParams: { config_id: LOGIN_CONFIG_ID, override_default_response_type: 'true' },
        accountEmail: async accessToken => {
            const data = await graph(accessToken, 'GET', '/me/accounts', { fields: 'name', limit: MAX_PAGE_SIZE }).catch(() => null)
            const names = Array.isArray(data?.data) ? data.data.map(page => (page as { name?: unknown }).name).filter((name): name is string => typeof name === 'string') : []
            return names.length ? names.join(', ') : undefined
        },
    },
    tools,
}
