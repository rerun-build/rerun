import { markdownExcerpt, mobileApi, type WhatsNewEntry } from '@rerun/contracts'
import { resolveLocale } from '@rerun/i18n'

import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { readWorkspaceChangelog, type ChangelogEntryView } from '@/lib/changelog/feed.server'

export const dynamic = 'force-dynamic'

// The sheet shows one sentence under the title: what a person would read of the body, on one line.
const BODY_MAX = 200

function whatsNewEntryOf(entry: ChangelogEntryView): WhatsNewEntry {
    return {
        id: entry.id,
        title: entry.title,
        body: markdownExcerpt(entry.bodyMd, BODY_MAX),
        imageAlt: entry.imageAlt,
        bannerUrl: entry.bannerUrl,
        bannerDarkUrl: entry.bannerDarkUrl,
        portraitUrl: entry.imageFill ? entry.imageUrl : null,
        portraitDarkUrl: entry.imageFill ? entry.imageDarkUrl : null,
        publishedAt: entry.publishedAt,
        unread: entry.unread,
    }
}

// The app names the language it shows, which already put the account's choice before the phone's.
export const GET = apiRoute(mobileApi.getWhatsNew, { auth: 'member' }, async ({ req, ctx, query }) => {
    const locale = resolveLocale({ userLocale: query.locale ?? ctx.userLocale, acceptLanguage: req.headers.get('accept-language') })
    const feed = await readWorkspaceChangelog(ctx, 'mobile', locale)
    return { entries: feed.entries.map(whatsNewEntryOf) }
})
