import type { MockLanguageModelV3 } from 'ai/test'

type CallOptions = Parameters<MockLanguageModelV3['doStream']>[0]

// What the model of a compaction test saw and is to answer: the turns its stream plays in order, the
// requests it streamed, the summaries asked at the end of a request (read from the cache) and the
// summaries asked of a transcript.
export type SummaryModel = { turns: unknown[][]; streamed: unknown[]; summarized: unknown[]; transcripts: number }

// The factory of `vi.mock('../agents/providers.js')`: a summary read from the cache answers "FROM THE
// CACHE" at the cost of 2,000 micro-dollars, one of a transcript "FROM A TRANSCRIPT".
export async function providersWithSummaryModel<Actual extends object>(actual: Actual, model: SummaryModel) {
    const { MockLanguageModelV3: Model } = await import('ai/test')
    const answer = (text: string, inputTokens: number) => ({
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: { inputTokens: { total: inputTokens, noCache: 10, cacheRead: inputTokens - 10, cacheWrite: 0 }, outputTokens: { total: 30, text: 30, reasoning: 0 } },
        warnings: [],
    })
    return {
        ...actual,
        modelFor: () =>
            new Model({
                doGenerate: async () => {
                    model.transcripts += 1
                    return answer('## Historical Task Snapshot\nFROM A TRANSCRIPT', 900) as never
                },
            }),
        resolveModel: () => ({
            model: new Model({
                doStream: async (options: CallOptions) => {
                    model.streamed.push(options.prompt)
                    const parts = model.turns.shift() ?? []
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
                },
                doGenerate: async (options: CallOptions) => {
                    model.summarized.push(options.prompt)
                    return { ...answer('## Historical Task Snapshot\nFROM THE CACHE', 70_000), providerMetadata: { openrouter: { usage: { cost: 0.002 } } } } as never
                },
            }),
            close: async () => {},
            quickReplies: () => undefined,
        }),
    }
}
