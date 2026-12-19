import { z } from 'zod'

// GET /api/v1/changelog: the latest announcements written for the mobile app, newest first, in the
// app's language. `body` is plain text of one line: the sheet shows a sentence, not markdown.
export const whatsNewQuerySchema = z.object({ locale: z.string().optional() })

export const whatsNewEntrySchema = z.object({
    id: z.string(),
    title: z.string(),
    body: z.string(),
    imageAlt: z.string().nullable(),
    // The 16:9 banner of the public page.
    bannerUrl: z.string().nullable(),
    bannerDarkUrl: z.string().nullable(),
    // The 5:6 portrait the sheet shows.
    portraitUrl: z.string().nullable(),
    portraitDarkUrl: z.string().nullable(),
    publishedAt: z.string(),
    unread: z.boolean(),
})
export type WhatsNewEntry = z.infer<typeof whatsNewEntrySchema>

export const whatsNewFeedSchema = z.object({ entries: z.array(whatsNewEntrySchema) })
export type WhatsNewFeed = z.infer<typeof whatsNewFeedSchema>

// POST /api/v1/changelog/seen: everything published up to `seenAt` is read on the phone.
export const markWhatsNewSeenSchema = z.object({ seenAt: z.iso.datetime({ offset: true }) })
