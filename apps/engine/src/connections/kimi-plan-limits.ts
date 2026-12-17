import { kimiUsagesSchema } from '@rerun/contracts'
import { kimiHomeDir } from '../config/paths.js'
import { logger } from '../lib/logger.js'
import { buildCommit } from '../runtime/build-info.js'
import { recordKimiPlanTier } from './kimi-account.js'
import { readKimiBaseUrl, readKimiToken } from './kimi-auth.js'
import { planLimitWindowsFromKimi, recordPlanLimits } from './plan-limits.js'
import { createPlanLimitsReader, PLAN_LIMITS_READ_TIMEOUT_MS } from './plan-limits-reader.js'

// A token this close to its end is left to the CLI, which renews it before its next call.
const EXPIRY_MARGIN_MS = 60_000

// How the engine names itself to Kimi: as what it is, never as the CLI.
const kimiUserAgent = () => `Rerun/${buildCommit() ?? 'dev'}`

// The windows of the plan as Kimi Code's own `/usage` reads them, `GET {base}/usages`: no model call,
// the access token the CLI holds. The engine never renews that token itself: the refresh token turns
// at each renewal and serves once, and the CLI would be left with a spent one. A token gone stale
// between two runs leaves the last reading in place until the next run renews it.
export const kimiPlanLimits = createPlanLimitsReader({
    provider: 'kimi',
    read: async connection => {
        const home = kimiHomeDir(connection.id)
        const token = await readKimiToken(home)
        if (!token?.accessToken || (token.expiresAt !== null && token.expiresAt - Date.now() < EXPIRY_MARGIN_MS)) return
        const response = await fetch(`${await readKimiBaseUrl(home)}/usages`, { headers: { Authorization: `Bearer ${token.accessToken}`, 'User-Agent': kimiUserAgent() }, redirect: 'error', signal: AbortSignal.timeout(PLAN_LIMITS_READ_TIMEOUT_MS) })
        if (!response.ok) {
            await response.body?.cancel()
            logger.warn({ connection: connection.id, status: response.status }, 'kimi plan limits read refused')
            return
        }
        const body = await response.json().catch(() => null)
        recordKimiPlanTier(connection.id, kimiUsagesSchema.safeParse(body).data ?? null)
        recordPlanLimits(connection.id, planLimitWindowsFromKimi(body))
    },
})
