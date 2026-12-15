import { logger, schedules } from '@trigger.dev/sdk/v3'

import { remindEndingOrganizationTrials } from '@/ee/services/organization-billing-notices.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// The day before the free trial of an organization ends, its owners are told what is charged. Every
// hour, so the reminder lands about a day ahead whatever time the trial started.
export const organizationTrialRemindersSchedule = schedules.task({
    id: 'organization-trial-reminders-hourly',
    cron: '7 * * * *',
    maxDuration: 300,
    // The next tick is the retry: an organization whose reminder did not leave is given back, and taken again.
    retry: { maxAttempts: 1 },
    run: async (_payload, { ctx }) => {
        // apps/ui/.env holds the production Supabase credentials: a local session must not email them.
        if (ctx.environment.type === 'DEVELOPMENT') {
            logger.log('organization trial reminders: skipped, dev environment')
            return null
        }
        const outcome = await remindEndingOrganizationTrials(createServiceRoleClient())
        logger.log('organization trial reminders', outcome)
        return outcome
    },
})
