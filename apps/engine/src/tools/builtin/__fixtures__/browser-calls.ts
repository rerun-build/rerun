import type { RunContext } from '../../../runtime/context.js'
import { HostBreaker } from '../../host-breaker.js'
import { browserTools } from '../browser.js'

// The calls the browser tests make. Imported once the test has set RERUN_DATA_DIR and its mocks.

export const agentId = 'browsing-agent'

export function ctxWith(id = agentId, config: Record<string, unknown> = {}): RunContext {
    return { agent: { id, config: { tools: { browser: true }, ephemeral: false, kind: 'user', ...config } }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as unknown as RunContext
}

// The line saying where the whole page is saved is asserted on its own, in the saved-page tests.
const withoutSavedLine = (text: string): string => text.replace(/\nSaved whole: [^\n]*/, '')

export async function navigate(ctx: any, args: Record<string, unknown>): Promise<string> {
    return withoutSavedLine((await (browserTools(ctx).browser_navigate as any).execute({ timeoutMs: 30_000, ...args }, { toolCallId: 'c', messages: [] })) as string)
}
