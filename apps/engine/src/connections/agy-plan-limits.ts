import { execFile } from 'node:child_process'
import { agyHomeDir } from '../config/paths.js'
import { logger } from '../lib/logger.js'
import { agyInstalled, agyPath, agyProcessEnv } from '../runtime/agy-cli.js'
import { ensureAgyAuth } from './agy-auth.js'
import { planLimitWindowsFromAgy, recordPlanLimits } from './plan-limits.js'
import { createPlanLimitsReader } from './plan-limits-reader.js'

// `agy usage --json` unpacks the CLI before it answers: slower than an HTTP read.
const USAGE_TIMEOUT_MS = 30_000

function runUsage(home: string): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile(agyPath(), ['usage', '--json'], { cwd: home, env: agyProcessEnv(home), timeout: USAGE_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
    })
}

// The JSON object the command prints, whatever log line came before it.
export function usageJsonOf(stdout: string): unknown {
    const start = stdout.indexOf('{')
    if (start < 0) return null
    try {
        return JSON.parse(stdout.slice(start))
    } catch {
        return null
    }
}

// The windows of the plan as Antigravity's own `usage` command reads them: no model call, the
// account's token. A box that never installed the CLI has nothing to read with.
export const antigravityPlanLimits = createPlanLimitsReader({
    provider: 'antigravity',
    canRead: () => agyInstalled(),
    read: async connection => {
        await ensureAgyAuth(connection)
        const home = agyHomeDir(connection.id)
        const windows = planLimitWindowsFromAgy(usageJsonOf(await runUsage(home)))
        if (!windows.length) logger.warn({ connection: connection.id }, 'antigravity usage answer in a shape not known: no reading kept')
        recordPlanLimits(connection.id, windows)
    },
})
