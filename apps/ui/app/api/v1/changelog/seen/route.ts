import { mobileApi } from '@rerun/contracts'

import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { markChangelogSeen } from '@/lib/changelog/feed.server'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.markWhatsNewSeen, { auth: 'member' }, async ({ ctx, body }) => {
    await markChangelogSeen(ctx.supabase, ctx.userId, body.seenAt, 'mobile')
})
