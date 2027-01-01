import { defineQuotas, type QuotaLimit } from '@/lib/apps/quotas'

// The pace recommended for one coworker in Slack, which never refuses a call. Its answers in the
// thread it was asked in are not counted: only what it posts elsewhere on its own, where a loop or a
// misunderstanding would flood a channel.

export type QuotaAction = 'post' | 'upload'

const DEFAULT_QUOTAS: Record<QuotaAction, QuotaLimit[]> = {
    post: [{ window: 'day', max: 200 }],
    upload: [{ window: 'day', max: 50 }],
}

const QUOTA_NOUNS: Record<QuotaAction, string> = {
    post: 'Slack message',
    upload: 'Slack file upload',
}

export const { quotaClaim, quotaNotice, quotaPace } = defineQuotas<QuotaAction>({
    envPrefix: 'SLACK_QUOTA',
    limits: DEFAULT_QUOTAS,
    nouns: QUOTA_NOUNS,
    notice: (noun, overage) =>
        `This call went through. This coworker is past the recommended ${noun} pace in Slack (${overage}). Past that pace, a repeated or unasked post floods the channel. The pace is advice: it blocks no call, and the user decides whether to go on.`,
})
