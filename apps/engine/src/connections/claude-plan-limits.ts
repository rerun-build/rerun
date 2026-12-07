import { logger } from '../lib/logger.js'
import { acquireClaudeLease, claudeTokenOf, ensureFreshClaudeToken } from './claude-token.js'
import { isCredentialRejected } from './credential-rejections.js'
import { planLimitWindowsFromClaudeUsage, readPlanLimits, recordPlanLimits, type ClaudeUsageAnswer } from './plan-limits.js'
import { createPlanLimitsReader, PLAN_LIMITS_READ_TIMEOUT_MS } from './plan-limits-reader.js'
import type { LoadedConnection } from './types.js'

const CLAUDE_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const CLAUDE_OAUTH_BETA = 'oauth-2025-04-20'
// A run that fails within seconds, again and again, must not turn into as many reads.
const AFTER_RUN_MIN_GAP_MS = 60_000

function lastReadingAt(connectionId: string): number {
    return Date.parse(readPlanLimits(connectionId)?.capturedAt ?? '') || 0
}

// The endpoint behind the CLI's `/usage`, which a run already reads in its Stop hook, asked off a
// run so the usage spent outside Rerun (Claude Desktop, Claude Code elsewhere) shows before the next
// run ends. Only a sign-in token carries the profile scope it needs: a `claude setup-token` value
// would be refused on every ask, so it is never sent. A refusal of the read flags nothing; the token
// refresh it may start does flag a dead refresh token, and from then on nothing is asked until the
// user signs in again.
export const claudePlanLimits = createPlanLimitsReader({
    provider: 'claude',
    canRead: connection => !!claudeTokenOf(connection) && !!connection.env.CLAUDE_CODE_OAUTH_REFRESH_TOKEN && !isCredentialRejected(connection.id),
    // Paced on the last attempt and on the last reading alike: a run that just ended read the usage in
    // its Stop hook, and asking again seconds later would only cost a request.
    isStale: (connection, lastAttemptAt, staleAfterMs) => Date.now() - Math.max(lastAttemptAt, lastReadingAt(connection.id)) >= staleAfterMs,
    read: async connection => {
        await ensureFreshClaudeToken(connection)
        // Held for the request: a rotation revokes the token it was sent with.
        const release = acquireClaudeLease(connection)
        try {
            const response = await fetch(CLAUDE_USAGE_URL, {
                headers: { Authorization: `Bearer ${claudeTokenOf(connection)}`, 'anthropic-beta': CLAUDE_OAUTH_BETA },
                redirect: 'error',
                signal: AbortSignal.timeout(PLAN_LIMITS_READ_TIMEOUT_MS),
            })
            if (!response.ok) {
                logger.warn({ connection: connection.id, status: response.status }, 'claude plan limits read refused')
                return
            }
            recordPlanLimits(connection.id, planLimitWindowsFromClaudeUsage((await response.json().catch(() => null)) as ClaudeUsageAnswer | null))
        } finally {
            release()
        }
    },
})

// The Stop hook only reads when a turn ends well: a cancelled run, a run that failed, or one the plan
// refused leaves nothing behind, and the refused one is when the reset time matters most.
export function refreshClaudePlanLimitsAfterRun(connection: LoadedConnection | null, runStartedAt: number): void {
    if (!connection || lastReadingAt(connection.id) >= runStartedAt) return
    if (Date.now() - claudePlanLimits.lastAttemptAt(connection.id) < AFTER_RUN_MIN_GAP_MS) return
    void claudePlanLimits.refresh(connection)
}
