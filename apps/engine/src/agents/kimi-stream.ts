import { isRecord } from '@rerun/contracts'
import { AcpRequestError, type AcpToolCall, type AcpUpdate } from './acp/client.js'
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
// Read by the loop as a context window to compact: Kimi's own words are "exceeded model token limit".
export const KIMI_CONTEXT_WINDOW = 'Kimi Code context window exceeded: the conversation is longer than the model takes'

export type KimiWindow = 'session' | 'weekly' | 'monthly'

export type KimiFailure =
    | { kind: 'limit'; window: KimiWindow }
    | { kind: 'model' }
    | { kind: 'no_plan' }
    | { kind: 'signed_out' }
    | { kind: 'concurrency' }
    | { kind: 'client_refused' }
    | { kind: 'context' }

// An account without Kimi Code and a sign-in refused both come as `-32000 Authentication required`
// (2.10.1): the first is told apart by its words, or Rerun would ask to sign in again an account that
// is signed in. A model the tier does not serve says so with its name, an account the plan dropped
// that its membership cannot be verified.
const NO_PLAN = /does not have access to Kimi Code|unable to verify your membership/i
const MODEL_REFUSED = /does not have access to (?!Kimi Code)\S|supports only \S+ up to \d+K context/i
const SIGNED_OUT = /authentication required|invalid authentication|api key appears to be invalid|may have expired/i
// The CLI's own sign-in refused (`OAuthUnauthorizedError`, 2.10.1): its stored token rejected at refresh,
// or no token at all. It comes in its words whatever the ACP code, and no retry brings the token back.
const CLI_SIGNED_OUT = /re-login required|run \/login to authenticate|token refresh unauthorized/i

function limitWindowOf(text: string): KimiWindow | null {
    if (!/usage limit/i.test(text)) return null
    if (/weekly|7-day/i.test(text)) return 'weekly'
    if (/monthly/i.test(text)) return 'monthly'
    return 'session'
}

// Kimi Code retries a failed model request itself, ten times over about two and a half minutes (2.10.1),
// and announces each retry as words of the answer: "Model request failed; retrying (attempt 3) · in 2s ·
// provider · Error: …". The notice is never the model's, and its cause is what a refusal reads from.
const RETRY_NOTICE = /^\s*Model request failed; retrying \(attempt \d+\)/

export function kimiRetryNotice(update: AcpUpdate): string | null {
    if (update.sessionUpdate !== 'agent_message_chunk' || !isRecord(update.content) || update.content.type !== 'text') return null
    const text = typeof update.content.text === 'string' ? update.content.text : ''
    return RETRY_NOTICE.test(text) ? text.trim() : null
}

// What Kimi Code refused, when it is one of the refusals Rerun reads (its texts as Kimi documents
// them and the CLI carries them, 2.10.1). Anything else (a 429 of a busy service, an engine
// overloaded) goes on in Kimi's words, which the engine already reads as a provider to retry.
export function kimiFailureOf(error: unknown): KimiFailure | null {
    const detail = error instanceof AcpRequestError && error.rpc.data !== undefined ? ` ${JSON.stringify(error.rpc.data)}` : ''
    const text = (error instanceof Error ? error.message : typeof error === 'string' ? error : '') + detail
    if (/access_terminated_error/i.test(text)) return { kind: 'client_refused' }
    if (/concurrent request limit/i.test(text)) return { kind: 'concurrency' }
    if (NO_PLAN.test(text)) return { kind: 'no_plan' }
    if (MODEL_REFUSED.test(text)) return { kind: 'model' }
    const window = limitWindowOf(text)
    if (window) return { kind: 'limit', window }
    if (/exceeded model token limit/i.test(text)) return { kind: 'context' }
    if (error instanceof AcpRequestError && error.rpc.code === -32000 && SIGNED_OUT.test(text)) return { kind: 'signed_out' }
    if (CLI_SIGNED_OUT.test(text)) return { kind: 'signed_out' }
    if (/\b401\b/.test(text) && SIGNED_OUT.test(text)) return { kind: 'signed_out' }
    return null
}
