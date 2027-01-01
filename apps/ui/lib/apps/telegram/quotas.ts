import { defineQuotas, type QuotaLimit } from '@/lib/apps/quotas'

// The pace recommended for one coworker's bot, which never refuses a call. Its answers in the chat it
// was written in are not counted: only what it sends elsewhere on its own, where a loop or a
// misunderstanding would flood a group.

export type QuotaAction = 'send' | 'upload'

const DEFAULT_QUOTAS: Record<QuotaAction, QuotaLimit[]> = {
    send: [{ window: 'day', max: 200 }],
    upload: [{ window: 'day', max: 50 }],
}

const QUOTA_NOUNS: Record<QuotaAction, string> = {
    send: 'Telegram message',
    upload: 'Telegram file',
}

export const { quotaClaim, quotaNotice, quotaPace } = defineQuotas<QuotaAction>({
    envPrefix: 'TELEGRAM_QUOTA',
    limits: DEFAULT_QUOTAS,
    nouns: QUOTA_NOUNS,
    notice: (noun, overage) =>
        `This call went through. This coworker is past the recommended ${noun} pace on Telegram (${overage}). Past that pace, a repeated or unasked message floods the chat. The pace is advice: it blocks no call, and the user decides whether to go on.`,
})
