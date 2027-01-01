import 'server-only'

import { APP_SLUGS, type AppSlug } from './apps'

export { syncAppConnector, unbindAgent } from '@/lib/apps/bindings'

// Slack, Teams and Telegram, for every workspace of an install they can call back.
export async function paidAppFlag(slug: AppSlug): Promise<boolean> {
    return APP_SLUGS.includes(slug)
}

export async function paidAppFlags(): Promise<Partial<Record<AppSlug, boolean>>> {
    return Object.fromEntries(APP_SLUGS.map(slug => [slug, true]))
}
