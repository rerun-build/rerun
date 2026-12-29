// The run context the registry tests build tools for. Imported after `registry-mocks`, so the modules
// it reaches load with their mocks in place.

type RunContext = import('../../runtime/context.js').RunContext

const { agentConfigSchema } = await import('../../agents/types.js')
const { buildTools } = await import('../registry.js')

const quiet = { warn() {}, info() {}, error() {}, debug() {} }

export function ctxWith(config: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, install = ''): RunContext {
    const agent = { id: 'reg-agent', config: agentConfigSchema.parse({ name: 'reg', ...config }), soul: '', install, env: {}, resolved: { provider: 'rerun', model: 'rerun-max', connection: null } }
    return { agent, sessionId: 's', logger: quiet, provider: 'rerun', model: 'rerun-max', turnOrder: 'message-first', ...extra } as unknown as RunContext
}

export async function namesOf(ctx: RunContext): Promise<string[]> {
    const { tools, close } = await buildTools(ctx)
    await close()
    return Object.keys(tools)
}
