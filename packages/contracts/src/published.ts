import { z } from 'zod'

export const publishedAccessModeSchema = z.enum(['public', 'workspace', 'password', 'invited'])
export type PublishedAccessMode = z.infer<typeof publishedAccessModeSchema>

// A link a coworker published, as the chat's card reads it again: the tool output only tells what the
// link was at the time of the call. `requestedAccess` is 'public' while a person still has to approve
// the public link the coworker asked for.
export const publishedLinkSchema = z.object({
    slug: z.string(),
    url: z.string(),
    path: z.string(),
    kind: z.enum(['file', 'site']),
    contentType: z.string(),
    title: z.string(),
    access: publishedAccessModeSchema,
    requestedAccess: z.literal('public').nullable(),
    thumbnailUrl: z.string().nullable(),
    // The capture is taken after the publish answers: a link updated a moment ago may still get one.
    updatedAt: z.string(),
})
export type PublishedLink = z.infer<typeof publishedLinkSchema>

// `file` is null once the link was unpublished, or is out of the person's reach.
export const publishedLinkReadSchema = z.object({ file: publishedLinkSchema.nullable() })

// The app settles only the public link a coworker asked for: the other modes stay on the web.
export const makePublishedPublicSchema = z.object({ access: z.literal('public') })

export const publishedLinkChangedSchema = z.object({ file: publishedLinkSchema })

// Where the app's chat loads a page live: the page's own host with a one-minute ticket, which it trades
// for its cookie on the first load. Null once the link was unpublished, is out of the person's reach, or
// where pages have no host of their own: the link then shows as its card.
export const publishedPageOpenSchema = z.object({ url: z.string().nullable() })

export const MAX_PUBLISHED_FILES = 300

// A version of a link, copied on the machine from the folder of its coworker (or the shared one) to
// `<slug>/<version>/<index>`: each file under its place in `paths`, so no name of a page reaches a path.
export const publishedCopySchema = z.object({
    scope: z.enum(['agent', 'shared']),
    paths: z.array(z.string().min(1)).min(1).max(MAX_PUBLISHED_FILES),
    slug: z.string().regex(/^[a-z0-9-]+$/),
    version: z.string().regex(/^[a-z0-9-]+$/),
})
export type PublishedCopy = z.infer<typeof publishedCopySchema>

export const publishedCopyResultSchema = z.object({ sizes: z.array(z.number()) })

// A link as a card names it: its host, and its path when it has one.
export function publishedHostOf(url: string): string {
    try {
        const { host, pathname } = new URL(url)
        return pathname === '/' ? host : `${host}${pathname}`
    } catch {
        return url
    }
}
