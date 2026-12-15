import type { RunContext } from '../../../runtime/context.js'
import { HostBreaker } from '../../host-breaker.js'
import { browserTools } from '../browser.js'

// The calls the browser tests make. Imported once the test has set RERUN_DATA_DIR and its mocks.

export const agentId = 'browsing-agent'

// Each context its own conversation: what one test read is no earlier read of the next.
let conversations = 0

export function ctxWith(id = agentId, config: Record<string, unknown> = {}): RunContext {
    return { agent: { id, config: { tools: { browser: true }, ephemeral: false, kind: 'user', ...config } }, sessionId: `s${++conversations}`, logger: { warn() {} }, hostBreaker: new HostBreaker() } as unknown as RunContext
}

// The line saying where the whole page is saved is asserted on its own, in the saved-page tests.
const withoutSavedLine = (text: string): string => text.replace(/\nSaved whole: [^\n]*/, '')

type NavigateArgs = Parameters<NonNullable<ReturnType<typeof browserTools>['browser_navigate']['execute']>>[0]

// The answer of browser_navigate as the model reads it, the line of the saved page included.
export async function navigateWhole(ctx: RunContext, args: Partial<NavigateArgs>): Promise<string> {
    const { execute } = browserTools(ctx).browser_navigate
    return String(await execute?.({ timeoutMs: 30_000, ...args } as NavigateArgs, { toolCallId: 'c', messages: [] }))
}

export async function navigate(ctx: RunContext, args: Partial<NavigateArgs>): Promise<string> {
    return withoutSavedLine(await navigateWhole(ctx, args))
}
