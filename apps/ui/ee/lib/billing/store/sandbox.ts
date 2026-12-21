// What the stores call a real payment. Everything else is free: Apple's Sandbox (TestFlight, App
// Review) and Xcode's local testing, Google's licence testers.
const LIVE_ENVIRONMENTS = new Set(['Production', 'production'])

export function isLiveStoreEnvironment(environment: string): boolean {
    return LIVE_ENVIRONMENTS.has(environment)
}

// A purchase nobody paid for only grants where it is meant to: every workspace of a hub that is not
// production (`STORE_SANDBOX_GRANTS=all`: staging, a test slot, a local run), and on production the
// few workspaces App Review buys from (`STORE_SANDBOX_WORKSPACE_IDS`). A TestFlight tester on the
// production hub gets no free credit, machine nor plan.
function sandboxGrantsTo(workspaceId: number | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
    if (env.STORE_SANDBOX_GRANTS === 'all') return true
    if (workspaceId === null || workspaceId === undefined) return false
    const allowed = (env.STORE_SANDBOX_WORKSPACE_IDS ?? '').split(',').map(id => Number.parseInt(id.trim(), 10))
    return allowed.includes(workspaceId)
}

export function storeGrantAllowed(environment: string, workspaceId: number | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
    return isLiveStoreEnvironment(environment) || sandboxGrantsTo(workspaceId, env)
}
