import { KIMI_NO_PLAN, isRecord } from '@rerun/contracts'
import { AcpRequestError, type AcpToolCall } from './acp/client.js'
import { agyPromptBlocks, type Prompt } from './antigravity-stream.js'

// Kimi Code names a tool of a client MCP server the way Claude does, `mcp__<server>__<tool>` (the
// pattern its agent files take, `mcp__rerun__*`): kept as it is, which every reader of the engine
// already takes apart. Its own tools have other names, and the agent Rerun runs has none of them.
export function kimiToolCall(call: Pick<AcpToolCall, 'name' | 'title' | 'rawInput'>): { toolName: string; input: Record<string, unknown> } {
    return { toolName: call.name ?? call.title ?? 'tool', input: isRecord(call.rawInput) ? call.rawInput : {} }
}

// A tool of a client server, run by Rerun's bridge or relays: the only calls Rerun approves.
export function isKimiClientMcpCall(call: Pick<AcpToolCall, 'name' | 'title'>): boolean {
    return (call.name ?? call.title ?? '').startsWith('mcp__')
}

// Kimi Code takes no system prompt from a client, and one process serves every coworker of the
// connection: Rerun's prompt opens the conversation, ahead of its history, and stays in the session a
// resumed turn picks up again.
export function kimiPromptBlocks(prompt: Prompt, resumed: boolean, system: string | undefined): ReturnType<typeof agyPromptBlocks> {
    const blocks = agyPromptBlocks(prompt, resumed)
    return !resumed && system ? [{ type: 'text', text: system }, ...blocks] : blocks
}

export const KIMI_SIGN_IN_REFUSED = 'Kimi sign-in refused (401): sign in to the Kimi account again in AI providers.'

// Both come as `-32000 Authentication required` (2.10.1): an account without Kimi Code is told apart by
// its words, or Rerun would ask to sign in again an account that is signed in.
const NO_PLAN = /does not have access to Kimi Code|upgrade your plan|unable to verify your membership/i
const SIGNED_OUT = /authentication required|invalid authentication|api key appears to be invalid|may have expired/i

// The sentence the chat knows for what Kimi Code refused, or null when it is no refusal Rerun reads
// yet (the limits, the models and the rest come with the plan readings).
export function kimiRefusal(error: unknown): string | null {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
    if (NO_PLAN.test(message)) return KIMI_NO_PLAN
    if (error instanceof AcpRequestError && error.rpc.code === -32000 && SIGNED_OUT.test(message)) return KIMI_SIGN_IN_REFUSED
    if (/\b401\b/.test(message) && SIGNED_OUT.test(message)) return KIMI_SIGN_IN_REFUSED
    return null
}
