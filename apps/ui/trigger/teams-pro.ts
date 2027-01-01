import { DAY_MS, errorMessage } from '@rerun/contracts'
import { taskLogger as logger } from '@rerun/cloud/tasks'
import type { SupabaseClient } from '@supabase/supabase-js'
import { queue, schedules } from '@trigger.dev/sdk/v3'
import type { Database } from '@/app/api/database.types'
import { unbindConnection } from '@/lib/apps/bindings'
import { updateConnection } from '@/lib/apps/connections'
import { runDailySteps } from '@/lib/apps/daily-steps'
import { createBotSecret } from '@/lib/apps/teams/bots'
import { openBotSecrets, removeTeamsBot, sealBotSecrets } from '@/lib/apps/teams/connections'
import { orgCatalogToken, TEAMS_APP_SLUG, TeamsSignInMissing } from '@/lib/apps/teams/org-token'
import { purgeOldDeliveries } from '@/lib/apps/webhook-deliveries'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

// Defined here and not beside the task that draws the faces: a self-hosted install runs this file in the
// Next bundle, which must not reach react-dom/server.
export const teamsQueue = queue({ name: 'teams-pro', concurrencyLimit: 2 })

// Adding a coworker takes under a minute: past an hour, whatever was creating it is gone.
const ADDING_GRACE_MS = 60 * 60_000
// Before its secret runs out, a bot gets a new one: the daily task has a month of tries.
const RENEW_SECRET_BEFORE_MS = 30 * DAY_MS

type Report = { done: number; failed: string[] }

async function each<T>(rows: T[], idOf: (row: T) => string, what: string, work: (row: T) => Promise<boolean>): Promise<Report> {
    const report: Report = { done: 0, failed: [] }
    for (const row of rows) {
        try {
            if (await work(row)) report.done++
        } catch (err) {
            report.failed.push(idOf(row))
            logger.warn(`teams pro: ${what}`, { id: idOf(row), error: errorMessage(err) })
        }
    }
    return report
}

// Renewed every day, an organization nobody touches for months stays signed in.
async function renewSignIns(supabase: Client): Promise<Report> {
    const { data, error } = await selectAll(supabase, 'workspace_apps', ['workspace_id'] as const, { app_slug: TEAMS_APP_SLUG, provider_credentials: { notNull: true } })
    if (error) throw new Error(error.message)
    return each(data ?? [], row => String(row.workspace_id), 'a Microsoft sign-in was not renewed', async row => {
        await orgCatalogToken(supabase, row.workspace_id, { renew: true })
        return true
    })
}

async function renewBotSecrets(supabase: Client, now: Date): Promise<Report> {
    const { data, error } = await selectAll(supabase, 'app_connections', ['id', 'provider_credentials'] as const, { app_slug: TEAMS_APP_SLUG, status: ['connected', 'paused'], provider_credentials: { notNull: true } })
    if (error) throw new Error(error.message)
    return each(data ?? [], row => row.id, 'the secret of a bot was not renewed', async row => {
        const secrets = openBotSecrets(row.provider_credentials)
        if (!secrets?.secretExpiresAt || Date.parse(secrets.secretExpiresAt) - now.getTime() > RENEW_SECRET_BEFORE_MS) return false
        await updateConnection(supabase, row.id, { provider_credentials: sealBotSecrets({ ...secrets, ...(await createBotSecret(secrets.objectId)) }) })
        return true
    })
}

// What a removal or an addition cut short left at Microsoft.
async function cleanUp(supabase: Client, now: Date): Promise<Report> {
    const columns = ['id', 'workspace_id', 'provider_credentials'] as const
    const { data: stuck, error } = await selectAll(supabase, 'app_connections', columns, { app_slug: TEAMS_APP_SLUG, status: 'connecting', created_at: { lt: new Date(now.getTime() - ADDING_GRACE_MS).toISOString() } })
    if (error) throw new Error(error.message)
    const released = await each(stuck ?? [], row => row.id, 'an addition cut short is still there', async row => {
        await unbindConnection(supabase, row.workspace_id, row.id, TEAMS_APP_SLUG)
        await updateConnection(supabase, row.id, { status: 'deleted' })
        return true
    })
    const { data: leftovers, error: unread } = await selectAll(supabase, 'app_connections', columns, { app_slug: TEAMS_APP_SLUG, status: 'deleted', provider_credentials: { notNull: true } })
    if (unread) throw new Error(unread.message)
    const removed = await each(leftovers ?? [], row => row.id, 'something of a coworker is still at Microsoft', async row => {
        try {
            await removeTeamsBot(supabase, row)
            return true
        } catch (err) {
            // Its bot is gone: only the entry in the organization's catalogue waits for its admin to sign in again.
            if (err instanceof TeamsSignInMissing) return false
            throw err
        }
    })
    return { done: removed.done, failed: [...released.failed, ...removed.failed] }
}

export async function teamsProDailyRun() {
    const supabase = createServiceRoleClient()
    const now = new Date()
    return runDailySteps('teams pro daily', {
        signIns: () => renewSignIns(supabase),
        secrets: () => renewBotSecrets(supabase, now),
        cleanup: () => cleanUp(supabase, now),
        purgedDeliveries: () => purgeOldDeliveries(supabase, TEAMS_APP_SLUG, now),
    })
}

export const teamsProDailySchedule = schedules.task({
    id: 'teams-pro-daily',
    cron: '44 3 * * *',
    queue: teamsQueue,
    maxDuration: 900,
    // A second try would do again the steps that went through: what failed waits for the next day.
    retry: { maxAttempts: 1 },
    run: async (_payload, { ctx }) => {
        // A test slot runs on a copy of production: the bots it reads there are the customers'.
        if (ctx.environment.type !== 'PRODUCTION') {
            logger.log('teams pro daily: skipped, not production')
            return null
        }
        return teamsProDailyRun()
    },
})
