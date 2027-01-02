import 'server-only'
import { disconnectConnection } from '@/app/api/_services/apps.service'
import { removeCoworkerFromSlack } from '@/app/api/_services/slack-apps.service'
import { removeCoworkerFromTeams } from '@/app/api/_services/teams-apps.service'
import { removeCoworkerFromTelegram } from '@/app/api/_services/telegram-apps.service'
import type { AppSlug } from '@/lib/apps/types'

// An account leaves the workspace and its coworkers, and its slot with it during the trial: a paid one stays
// on the bill. A coworker's own Slack app, Teams app or Telegram bot leaves the way its app takes it out,
// which needs no other coworker's consent.
export async function disconnectPaidAppAccount(slug: AppSlug, connectionId: string): Promise<void> {
    if (slug === 'slack') return removeCoworkerFromSlack(connectionId)
    if (slug === 'teams') return removeCoworkerFromTeams(connectionId)
    if (slug === 'telegram') return removeCoworkerFromTelegram(connectionId)
    return disconnectConnection(slug, connectionId)
}
