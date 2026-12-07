import { GROK_PROXY_BASE_URL } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { grokFetch } from './grok-proxy.js'
import { planLimitWindowsFromGrok, recordPlanLimits } from './plan-limits.js'
import { createPlanLimitsReader, PLAN_LIMITS_READ_TIMEOUT_MS } from './plan-limits-reader.js'

// The week's allowance as Grok Build reads it. A reading that fails or comes back in a shape the
// parser does not know leaves the last one in place, never a made-up one.
export const grokPlanLimits = createPlanLimitsReader({
    provider: 'grok',
    read: async connection => {
        const response = await grokFetch({ connection, sessionId: `plan-limits-${connection.id}` })(`${GROK_PROXY_BASE_URL}/billing?format=credits`, { signal: AbortSignal.timeout(PLAN_LIMITS_READ_TIMEOUT_MS) })
        if (!response.ok) {
            await response.body?.cancel()
            logger.warn({ connection: connection.id, status: response.status }, 'grok plan limits read refused')
            return
        }
        const windows = planLimitWindowsFromGrok(await response.json().catch(() => null))
        if (!windows.length) logger.warn({ connection: connection.id }, 'grok plan limits answer in a shape not known: no reading kept')
        recordPlanLimits(connection.id, windows)
    },
})
