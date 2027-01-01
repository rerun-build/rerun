import { errorMessage } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { taskLogger as logger } from '@rerun/cloud/tasks'
import { queue, schedules } from '@trigger.dev/sdk/v3'
import type { Database } from '@/app/api/database.types'
import { unbindConnection } from '@/lib/apps/bindings'
import { markNeedsReconnect, updateConnection } from '@/lib/apps/connections'
import { runDailySteps } from '@/lib/apps/daily-steps'
import { getMe, getWebhookInfo, isDeadToken, setWebhook } from '@/lib/apps/telegram/client'
import { TELEGRAM_APP_SLUG, openBotToken, removeTelegramBot, telegramWebhookUrl } from '@/lib/apps/telegram/connections'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

// A bot whose setup stopped half way (the hub restarted between the row and the webhook) holds a slot.
export const UNFINISHED_GRACE_MS = 24 * 60 * 60_000
// Telegram retries an update for a day at most: a claim older than that guards nothing.
const DELIVERY_RETENTION_MS = 24 * 60 * 60_000

export const telegramQueue = queue({ name: 'telegram-pro', concurrencyLimit: 2 })

type BotReport = { signedOut: string[]; webhooksReset: string[]; failed: string[] }

/**
 * A token revoked in @BotFather leaves the coworker waiting for a new one. A webhook that points
 * elsewhere (the same token used by another tool, or the hub's address changed) is pointed back.
 */
async function checkBots(supabase: Client): Promise<BotReport> {
    const { data: connections, error } = await selectAll(supabase, 'app_connections', ['id', 'workspace_id', 'label', 'provider_credentials', 'provider_webhook_secret'] as const, { app_slug: TELEGRAM_APP_SLUG, status: ['connected', 'paused'] })
    if (error) throw new Error(`the Telegram bots were not read: ${error.message}`)
    const report: BotReport = { signedOut: [], webhooksReset: [], failed: [] }
    for (const connection of connections) {
        let token: string | null
        try {
            token = openBotToken(connection.provider_credentials)
        } catch (err) {
            // A token that does not open says nothing of the bot: the coworker is left as it is.
            logger.warn('telegram pro: the token of a coworker does not open', { connection: connection.id, error: errorMessage(err) })
            continue
        }
        try {
            if (!token) throw new Error('no bot token')
            await getMe(token)
            const expected = await telegramWebhookUrl(connection.workspace_id, connection.id)
            if ((await getWebhookInfo(token)).url !== expected && connection.provider_webhook_secret) {
                await setWebhook(token, expected, connection.provider_webhook_secret)
                report.webhooksReset.push(connection.id)
            }
        } catch (err) {
            if (token && !isDeadToken(err)) {
                report.failed.push(connection.id)
                logger.warn('telegram pro: a bot could not be checked', { connection: connection.id, error: errorMessage(err) })
                continue
            }
            report.signedOut.push(connection.id)
            await markNeedsReconnect(supabase, connection, TELEGRAM_APP_SLUG, 'token_revoked')
        }
    }
    return report
}

// Webhooks still set behind a row that is gone (a removal that failed), and setups that never finished.
async function cleanUp(supabase: Client, now: Date): Promise<{ removed: string[]; failed: string[] }> {
    const cutoff = new Date(now.getTime() - UNFINISHED_GRACE_MS).toISOString()
    const [leftovers, stale] = await Promise.all([
        selectAll(supabase, 'app_connections', ['id', 'workspace_id', 'provider_credentials'] as const, { app_slug: TELEGRAM_APP_SLUG, status: 'deleted', provider_credentials: { notNull: true } }),
        selectMany(supabase, 'app_connections', ['id', 'workspace_id', 'provider_credentials'] as const, { app_slug: TELEGRAM_APP_SLUG, status: 'connecting', created_at: { lt: cutoff } }),
    ])
    if (leftovers.error) throw new Error(`the Telegram bots left behind were not read: ${leftovers.error.message}`)
    if (stale.error) throw new Error(`the unfinished Telegram setups were not read: ${stale.error.message}`)
    const report = { removed: [] as string[], failed: [] as string[] }
    const released: NonNullable<typeof stale.data> = []
    for (const row of stale.data ?? []) {
        try {
            await unbindConnection(supabase, row.workspace_id, row.id, TELEGRAM_APP_SLUG)
            await updateConnection(supabase, row.id, { status: 'deleted', pause_reason: 'never_finished' })
            released.push(row)
        } catch (err) {
            report.failed.push(row.id)
            logger.warn('telegram pro: an unfinished setup keeps its slot', { connection: row.id, error: errorMessage(err) })
        }
    }
    for (const row of [...leftovers.data, ...released]) {
        try {
            await removeTelegramBot(supabase, row)
            report.removed.push(row.id)
        } catch (err) {
            report.failed.push(row.id)
            logger.warn('telegram pro: a webhook is still set', { connection: row.id, error: errorMessage(err) })
        }
    }
    return report
}

async function purgeDeliveries(supabase: Client, now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_MS).toISOString()
    const { count, error } = await supabase.from('app_webhook_events').delete({ count: 'exact' }).eq('app_slug', TELEGRAM_APP_SLUG).lt('received_at', cutoff)
    if (error) throw new Error(error.message)
    return count ?? 0
}

export async function telegramProDailyRun() {
    const supabase = createServiceRoleClient()
    const now = new Date()
    return runDailySteps('telegram pro daily', {
        bots: () => checkBots(supabase),
        cleanup: () => cleanUp(supabase, now),
        purgedDeliveries: () =>
            purgeDeliveries(supabase, now).catch(err => {
                logger.warn('telegram pro: the old deliveries were not purged', { error: errorMessage(err) })
                return 0
            }),
    })
}

export const telegramProDailySchedule = schedules.task({
    id: 'telegram-pro-daily',
    cron: '47 3 * * *',
    queue: telegramQueue,
    maxDuration: 900,
    // A second try would do again the steps that went through: what failed waits for the next day.
    retry: { maxAttempts: 1 },
    run: async (_payload, { ctx }) => {
        // A test slot runs on a copy of production: pointing a customer's bot at the slot would take its
        // messages away from production.
        if (ctx.environment.type !== 'PRODUCTION') {
            logger.log('telegram pro daily: skipped, not production')
            return null
        }
        return telegramProDailyRun()
    },
})
