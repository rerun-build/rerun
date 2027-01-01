import { errorMessage } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { taskLogger as logger } from '@rerun/cloud/tasks'
import { queue, schedules } from '@trigger.dev/sdk/v3'
import type { Database } from '@/app/api/database.types'
import { markNeedsReconnect, updateConnection } from '@/lib/apps/connections'
import { runDailySteps } from '@/lib/apps/daily-steps'
import { unbindConnection } from '@/lib/apps/bindings'
import { authTest, isDeadToken } from '@/lib/apps/slack/client'
import { ALWAYS_ROTATE_MS, SLACK_APP_SLUG, SlackConfigTokenMissing, freshConfigToken } from '@/lib/apps/slack/config-token'
import { openAppSecrets, removeSlackApp } from '@/lib/apps/slack/connections'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

// A coworker added to Slack whose app nobody allowed within a day is taken back out: it holds a slot.
export const UNAUTHORIZED_GRACE_MS = 24 * 60 * 60_000
// Slack redelivers an event for an hour at most: a claim older than a day guards nothing.
const DELIVERY_RETENTION_MS = 24 * 60 * 60_000

export const slackQueue = queue({ name: 'slack-pro', concurrencyLimit: 2 })

async function rotateTokens(supabase: Client): Promise<{ rotated: number; dead: number[]; failed: number[] }> {
    const { data: apps, error } = await selectAll(supabase, 'workspace_apps', ['workspace_id'] as const, { app_slug: SLACK_APP_SLUG, provider_credentials: { notNull: true } })
    if (error) throw new Error(`the Slack workspaces were not read: ${error.message}`)
    const report = { rotated: 0, dead: [] as number[], failed: [] as number[] }
    for (const { workspace_id: workspaceId } of apps) {
        try {
            await freshConfigToken(supabase, workspaceId, Date.now, ALWAYS_ROTATE_MS)
            report.rotated++
        } catch (err) {
            if (err instanceof SlackConfigTokenMissing) report.dead.push(workspaceId)
            else report.failed.push(workspaceId)
            logger.warn('slack pro: configuration token did not rotate', { workspaceId, error: errorMessage(err) })
        }
    }
    return report
}

// A bot token Slack no longer takes means the app was uninstalled or its token revoked without an
// event reaching us: the coworker waits for someone to allow it again.
async function checkBots(supabase: Client): Promise<string[]> {
    const { data: connections, error } = await selectAll(supabase, 'app_connections', ['id', 'workspace_id', 'label', 'provider_credentials'] as const, { app_slug: SLACK_APP_SLUG, status: 'connected' })
    if (error) throw new Error(`the Slack coworkers were not read: ${error.message}`)
    const signedOut: string[] = []
    for (const connection of connections) {
        let botToken: string | undefined
        try {
            botToken = openAppSecrets(connection.provider_credentials)?.botToken
        } catch (err) {
            // Secrets that do not open say nothing of the bot: the coworker is left as it is.
            logger.warn('slack pro: the secrets of a coworker do not open', { connection: connection.id, error: errorMessage(err) })
            continue
        }
        try {
            if (!botToken) throw new Error('no bot token')
            await authTest(botToken)
        } catch (err) {
            if (botToken && !isDeadToken(err)) continue
            signedOut.push(connection.id)
            await markNeedsReconnect(supabase, connection, 'slack', 'token_revoked')
        }
    }
    return signedOut
}

// Apps still in Slack behind a row that is gone (a removal that failed), and additions nobody
// allowed within a day.
async function cleanUp(supabase: Client, now: Date): Promise<{ removed: string[]; failed: string[] }> {
    const cutoff = new Date(now.getTime() - UNAUTHORIZED_GRACE_MS).toISOString()
    const [leftovers, stale] = await Promise.all([
        selectAll(supabase, 'app_connections', ['id', 'workspace_id', 'provider_account_id', 'provider_credentials'] as const, { app_slug: SLACK_APP_SLUG, status: 'deleted', provider_credentials: { notNull: true } }),
        selectMany(supabase, 'app_connections', ['id', 'workspace_id', 'provider_account_id', 'provider_credentials', 'label'] as const, { app_slug: SLACK_APP_SLUG, status: 'connecting', created_at: { lt: cutoff } }),
    ])
    if (leftovers.error) throw new Error(`the Slack apps left behind were not read: ${leftovers.error.message}`)
    if (stale.error) throw new Error(`the Slack additions nobody allowed were not read: ${stale.error.message}`)
    const report = { removed: [] as string[], failed: [] as string[] }
    // An addition nobody allowed gives its slot back first: its app leaves Slack below, or with the
    // leftovers of a later run when no configuration token is there to delete it now.
    const released: NonNullable<typeof stale.data> = []
    for (const row of stale.data ?? []) {
        try {
            await unbindConnection(supabase, row.workspace_id, row.id, 'slack')
            await updateConnection(supabase, row.id, { status: 'deleted', pause_reason: 'never_allowed' })
            released.push(row)
        } catch (err) {
            report.failed.push(row.id)
            logger.warn('slack pro: an addition nobody allowed keeps its slot', { connection: row.id, error: errorMessage(err) })
        }
    }
    for (const row of [...leftovers.data, ...released]) {
        try {
            await removeSlackApp(supabase, row)
            report.removed.push(row.id)
        } catch (err) {
            report.failed.push(row.id)
            logger.warn('slack pro: an app is still in Slack', { connection: row.id, error: errorMessage(err) })
        }
    }
    return report
}

async function purgeDeliveries(supabase: Client, now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_MS).toISOString()
    const { count, error } = await supabase.from('app_webhook_events').delete({ count: 'exact' }).eq('app_slug', SLACK_APP_SLUG).lt('received_at', cutoff)
    if (error) throw new Error(error.message)
    return count ?? 0
}

export async function slackProDailyRun() {
    const supabase = createServiceRoleClient()
    const now = new Date()
    return runDailySteps('slack pro daily', {
        tokens: () => rotateTokens(supabase),
        signedOut: () => checkBots(supabase),
        cleanup: () => cleanUp(supabase, now),
        purgedDeliveries: () =>
            purgeDeliveries(supabase, now).catch(err => {
                logger.warn('slack pro: the old deliveries were not purged', { error: errorMessage(err) })
                return 0
            }),
    })
}

export const slackProDailySchedule = schedules.task({
    id: 'slack-pro-daily',
    cron: '41 3 * * *',
    queue: slackQueue,
    maxDuration: 900,
    // A second try would do again the steps that went through: what failed waits for the next day.
    retry: { maxAttempts: 1 },
    run: async (_payload, { ctx }) => {
        // A test slot runs on a copy of production: the tokens and the apps it reads there are the
        // customers', and rotating a token here would end the pair production holds.
        if (ctx.environment.type !== 'PRODUCTION') {
            logger.log('slack pro daily: skipped, not production')
            return null
        }
        return slackProDailyRun()
    },
})
