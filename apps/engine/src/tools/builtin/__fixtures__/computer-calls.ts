import { agentConfigSchema } from '../../../agents/types.js'
import { computerTools } from '../computer.js'

// The calls the computer tests make. Imported once the test has set its mocks.

type Built = ReturnType<typeof computerTools>
const open: Built[] = []

export function ctxWith(id = 'a1', tools: Record<string, boolean> = {}, extra: Record<string, unknown> = {}, env: Record<string, string> = {}) {
    return { agent: { id, env, config: agentConfigSchema.parse({ name: 'x', tools: { computer: true, ...tools } }) }, sessionId: 's', ...extra } as any
}

export function build(ctx: any): Built {
    const built = computerTools(ctx)
    open.push(built)
    return built
}

export const act = (built: Built, input: Record<string, unknown>): Promise<any> => (built.tools.computer as any).execute(input, { toolCallId: 'c', messages: [] })
export const openApp = (built: Built, input: Record<string, unknown>): Promise<any> => (built.tools.computer_open_app as any).execute(input, { toolCallId: 'c', messages: [] })

export function releaseAll(): void {
    for (const built of open.splice(0)) built.release()
}

export const settled = <T>(work: Promise<T>): Promise<T> => work
