import { generateText, type LanguageModel, type ModelMessage, type ToolSet } from 'ai'
import { deadlineSignal, raceAbort } from '../../lib/abort.js'
import type { RunContext } from '../context.js'
import type { CompactionSummary } from './compact.js'

type GenerateOptions = Parameters<typeof generateText>[0]

/**
 * The last request a run sent, as its provider cached it: the same model, system, tools and options,
 * and `messagesOf`, which turns a conversation into the messages that request carried (its cache
 * breakpoints, its tool results in tool messages). A summary asked as one more message at the end of it
 * reads the whole conversation from the cache, where a summary asked in a prompt of its own is paid in full.
 */
export type LastCall = {
    model: LanguageModel
    system: GenerateOptions['system']
    tools: ToolSet
    activeTools?: string[]
    providerOptions?: GenerateOptions['providerOptions']
    messagesOf: (conversation: ModelMessage[]) => ModelMessage[]
}

// The tools stay in the request, as they are part of what the provider cached, but none can run: a
// call ends the summary, which is then taken the other way.
function withoutExecution(tools: ToolSet): ToolSet {
    return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, execute: undefined }]))
}

export type CachedSummary = CompactionSummary & { calledTools: string[] }

export async function summarizeFromLastCall(ctx: RunContext, call: LastCall, conversation: ModelMessage[], ask: string, maxOutputTokens: number, timeoutMs: number): Promise<CachedSummary> {
    const startedAt = Date.now()
    const signal = deadlineSignal(timeoutMs, ctx.abortSignal)
    const result = await raceAbort(
        generateText({
            model: call.model,
            system: call.system,
            messages: call.messagesOf([...conversation, { role: 'user', content: ask }]),
            tools: withoutExecution(call.tools),
            activeTools: call.activeTools,
            providerOptions: call.providerOptions,
            maxOutputTokens,
            abortSignal: signal,
        }),
        signal,
    )
    return { text: result.text.trim(), usage: result.usage, providerMetadata: result.providerMetadata, request: result.request, durationMs: Date.now() - startedAt, calledTools: result.toolCalls.map(c => c.toolName) }
}
