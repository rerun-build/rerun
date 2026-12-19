import { mobileApi, type WhatsNewFeed } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchWhatsNew(caller: Caller, locale: string): Promise<WhatsNewFeed> {
    return hub(mobileApi.getWhatsNew, { ...caller, query: { locale } })
}

export async function markWhatsNewSeen(caller: Caller, seenAt: string): Promise<void> {
    await hub(mobileApi.markWhatsNewSeen, { ...caller, body: { seenAt } })
}
