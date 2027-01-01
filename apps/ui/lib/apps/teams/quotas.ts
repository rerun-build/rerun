import { defineQuotas, type QuotaLimit } from '@/lib/apps/quotas'

// The pace recommended for one coworker in Teams, which never refuses a call. Its answers where it was asked
// are not counted: only what it posts elsewhere on its own, where a loop would flood a channel.

// Each one creates a bot and an app at Microsoft: a workspace adds its whole team in a day, a loop does not.
export const DAILY_COWORKERS_ADDED_LIMIT = 50

export type QuotaAction = 'post'

const DEFAULT_QUOTAS: Record<QuotaAction, QuotaLimit[]> = { post: [{ window: 'day', max: 200 }] }

export const { quotaClaim, quotaNotice, quotaPace } = defineQuotas<QuotaAction>({
    envPrefix: 'TEAMS_QUOTA',
    limits: DEFAULT_QUOTAS,
    nouns: { post: 'Teams message' },
    notice: (noun, overage) =>
        `You are past the recommended ${noun} pace in Microsoft Teams (${overage}). This call went through. Check you are not repeating yourself or posting where nobody asked, tell the user once in one line, and go on only with what they asked for.`,
})
