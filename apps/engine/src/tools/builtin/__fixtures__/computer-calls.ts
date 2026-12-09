import { agentConfigSchema } from '../../../agents/types.js'
import type { RunContext } from '../../../runtime/context.js'
import { computerTools } from '../computer.js'

// The calls the computer tests make. Imported once the test has set its mocks.

type Built = ReturnType<typeof computerTools>

export type ComputerReply = {
    status: 'done' | 'refused' | 'failed'
    reason?: string
    screen?: [number, number]
    screenshotId?: string
    screenshotPath?: string
    next?: string
}

type CallableTool = {
    execute: (input: Record<string, unknown>, options: { toolCallId: string; messages: [] }) => Promise<ComputerReply>
    inputSchema: { safeParse: (input: unknown) => { success: boolean } }
}

const open: Built[] = []

export function ctxWith(id = 'a1', tools: Record<string, boolean> = {}, extra: Record<string, unknown> = {}, env: Record<string, string> = {}): RunContext {
    return { agent: { id, env, config: agentConfigSchema.parse({ name: 'x', tools: { computer: true, ...tools } }) }, sessionId: 's', ...extra } as unknown as RunContext
}

export function build(ctx: RunContext): Built {
    const built = computerTools(ctx)
    open.push(built)
    return built
}

export const toolOf = (built: Built, name: 'computer' | 'computer_open_app'): CallableTool => built.tools[name] as unknown as CallableTool
export const act = (built: Built, input: Record<string, unknown>): Promise<ComputerReply> => toolOf(built, 'computer').execute(input, { toolCallId: 'c', messages: [] })
export const openApp = (built: Built, input: Record<string, unknown>): Promise<ComputerReply> => toolOf(built, 'computer_open_app').execute(input, { toolCallId: 'c', messages: [] })

export function releaseAll(): void {
    for (const built of open.splice(0)) built.release()
}

export const settled = <T>(work: Promise<T>): Promise<T> => work
