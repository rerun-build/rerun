import { logger, queue, schedules } from '@trigger.dev/sdk/v3'
import { sweepWaitingRequests } from '@/app/api/_services/run-alert.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'

const runAlertQueue = queue({ name: 'run-alert-approvals', concurrencyLimit: 1 })

// Nothing happens when a request grows old, so the alerts on approvals left waiting are swept. The
// shortest wait one can set is an hour: a quarter of an hour late is soon enough.
export const runAlertApprovals = schedules.task({
    id: 'run-alert-approvals',
    cron: '*/15 * * * *',
    queue: runAlertQueue,
    maxDuration: 600,
    // The next sweep is the retry.
    retry: { maxAttempts: 1 },
    run: async () => {
        const sweep = await sweepWaitingRequests(createServiceRoleClient())
        logger.log('waiting requests swept', sweep)
        return sweep
    },
})
