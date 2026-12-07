import { CONNECTION_TOKEN_KEY, OPENCODE_USAGE_URL } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { opencodeUserAgent } from '../runtime/build-info.js'
import { planLimitWindowsFromOpencode, recordPlanLimits } from './plan-limits.js'
import { createPlanLimitsReader, PLAN_LIMITS_READ_TIMEOUT_MS } from './plan-limits-reader.js'

// Nothing here ever flags the key as refused: what `/usage` answers a key with Console credits and no
// Go plan has not been measured, and a valid key read as refused would lock the user out. A run
// answered with a 401 is what raises it.
export const opencodePlanLimits = createPlanLimitsReader({
    provider: 'opencode',
    canRead: connection => !!connection.env[CONNECTION_TOKEN_KEY.opencode],
    read: async connection => {
        const response = await fetch(OPENCODE_USAGE_URL, {
            headers: { Authorization: `Bearer ${connection.env[CONNECTION_TOKEN_KEY.opencode]}`, 'User-Agent': opencodeUserAgent() },
            redirect: 'error',
            signal: AbortSignal.timeout(PLAN_LIMITS_READ_TIMEOUT_MS),
        })
        if (!response.ok) {
            await response.body?.cancel()
            logger.warn({ connection: connection.id, status: response.status }, 'opencode plan limits read refused')
            return
        }
        recordPlanLimits(connection.id, planLimitWindowsFromOpencode(await response.json().catch(() => null)))
    },
})
