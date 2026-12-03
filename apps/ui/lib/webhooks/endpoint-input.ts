import 'server-only'

import { AppError } from '@/lib/i18n/action-error'
import { resolvesToPublicAddresses } from '@/lib/net/public-fetch'
import { allowsPrivateWebhookUrls } from '@/lib/webhooks/private-urls'

const NAME_MAX = 80

// What a webhook endpoint is saved with, a workspace's or an organization's: checked on the server,
// whatever the screen or the API already checked.

export async function validWebhookUrl(raw: string): Promise<string> {
    let url: URL
    try {
        url = new URL(raw.trim())
    } catch {
        throw new AppError('webhookUrlInvalid')
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new AppError('webhookUrlInvalid')
    if (!allowsPrivateWebhookUrls() && !(await resolvesToPublicAddresses(url.hostname))) throw new AppError('webhookUrlNotPublic')
    return url.toString()
}

export function validWebhookEvents<T extends string>(events: string[], known: (value: string) => value is T): T[] {
    const kept = [...new Set(events)].filter(known)
    if (kept.length === 0) throw new AppError('webhookNeedsEvents')
    return kept
}

export function validWebhookName(raw: string): string {
    const name = raw.trim()
    if (!name) throw new AppError('webhookNameRequired')
    if (name.length > NAME_MAX) throw new AppError('nameTooLongDot', { max: NAME_MAX })
    return name
}
