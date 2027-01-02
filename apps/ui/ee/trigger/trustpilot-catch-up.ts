// One-off (RER-2077): the customers already past the window of `trustpilot_invite` when it moved to 14
// days. Run by hand, a few a day, once their number was approved. To delete after its last wave.
import { errorMessage } from '@rerun/contracts'
import { AbortTaskRunError, logger, task } from '@trigger.dev/sdk/v3'
import { pickLifecycleEmail } from '@/ee/lib/lifecycle/decide'
import { loadLifecycleContext } from '@/ee/lib/lifecycle/discovery'
import { findTrustpilotBacklog } from '@/ee/lib/lifecycle/discovery-customers'
import { deliverLifecycleEmail, lifecycleSkipReason, type DeliverInput } from '@/ee/lib/lifecycle/send'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { lifecycleQueue } from './lifecycle-emails'

// `dryRun` counts who would be asked. A real run sends `perDay` emails at most, then starts again a day
// later until `days` waves went out: never more than `perDay * days` emails. A wave that tried everybody
// is followed too: who was capped that day, or missed on a rate limit or a failed read, has no sweep left.
type CatchUpPayload = { dryRun?: boolean; perDay?: number; days?: number }

type CatchUpReport = { considered: number; picked: number; asked: number; skipped: Record<string, number>; nextWave: boolean }

const isCount = (value: number | undefined): value is number => Number.isInteger(value) && (value ?? 0) > 0

async function reasonNotAsked(supabase: ReturnType<typeof createServiceRoleClient>, input: DeliverInput, dryRun: boolean): Promise<string | null> {
    try {
        if (dryRun) return await lifecycleSkipReason(supabase, input)
        const result = await deliverLifecycleEmail(supabase, input)
        return result.sent ? null : result.reason
    } catch (err) {
        return errorMessage(err)
    }
}

async function runWave(perDay: number, dryRun: boolean): Promise<Omit<CatchUpReport, 'nextWave'>> {
    const supabase = createServiceRoleClient()
    const now = new Date()
    const backlog = await findTrustpilotBacklog(supabase, now)
    const context = await loadLifecycleContext(supabase, now, undefined, backlog)
    const inputs = context.snapshots.flatMap((snapshot): DeliverInput[] => {
        const candidate = backlog.has(snapshot.workspaceId) ? pickLifecycleEmail(snapshot, now, { ladder: ['trustpilot_invite'], late: true }) : null
        const user = candidate && context.users.get(candidate.userId)
        return candidate && user ? [{ candidate, snapshot, user, workspace: context.workspaces.get(candidate.workspaceId), agentName: null, now }] : []
    })

    const skipped: Record<string, number> = {}
    let asked = 0
    for (const input of inputs) {
        if (asked >= perDay) break
        const reason = await reasonNotAsked(supabase, input, dryRun)
        if (reason === null) asked++
        else skipped[reason] = (skipped[reason] ?? 0) + 1
    }
    return { considered: backlog.size, picked: inputs.length, asked, skipped }
}

export const trustpilotCatchUp = task({
    id: 'trustpilot-catch-up',
    // The sweep's queue: the two never pick the same person at the same time.
    queue: lifecycleQueue,
    maxDuration: 900,
    retry: { maxAttempts: 1 },
    run: async ({ dryRun = false, perDay, days }: CatchUpPayload, { ctx }): Promise<CatchUpReport> => {
        if (dryRun) {
            const report = { ...(await runWave(Infinity, true)), nextWave: false }
            logger.log('trustpilot catch-up: would ask', report)
            return report
        }
        if (!isCount(perDay) || !isCount(days)) throw new AbortTaskRunError('Pass { dryRun: true }, or { perDay, days } once the number was approved')
        // A local worker holds the production database: its sends, redirected or not, would be recorded there.
        if (ctx.environment.type === 'DEVELOPMENT') throw new AbortTaskRunError('Only a dry run is allowed in development')
        // Staging runs on a clone of production, where every recipient is a real person.
        if (ctx.environment.type !== 'PRODUCTION' && !process.env.EMAIL_REDIRECT_TO) throw new AbortTaskRunError('EMAIL_REDIRECT_TO is not set outside production')

        const report = { ...(await runWave(perDay, false)), nextWave: days > 1 }
        logger.log('trustpilot catch-up', report)
        if (report.nextWave) await trustpilotCatchUp.trigger({ perDay, days: days - 1 }, { delay: '24h' })
        return report
    },
})
