import { logger, queue, schedules } from '@trigger.dev/sdk/v3'

import { runModelDiscovery } from '@/app/api/_services/model-discovery.service'
import { sweepModels } from '@/app/api/_services/model-sweep.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'

const modelsQueue = queue({ name: 'model-discovery', concurrencyLimit: 1 })

// Every morning (RER-1465): the providers' public catalogues into `ai_models`, then every engine of
// the fleet gets the models discovered since and loses the ones their provider retired.
export const modelDiscoveryDaily = schedules.task({
    id: 'model-discovery-daily',
    cron: { pattern: '20 6 * * *', timezone: 'Europe/Paris' },
    queue: modelsQueue,
    maxDuration: 1800,
    // Tomorrow's run is the retry.
    retry: { maxAttempts: 1 },
    run: async () => {
        const supabase = createServiceRoleClient()
        const discovery = await runModelDiscovery(supabase)
        logger.log('models discovered', { added: discovery.added, retired: discovery.retirements, outages: discovery.outages })
        const sweep = await sweepModels(supabase, { outages: discovery.outages })
        logger.log('models swept', sweep)
        return { added: discovery.added, retirements: discovery.retirements, outages: discovery.outages, sweep }
    },
})
