import type { MockLanguageModelV3 } from 'ai/test'

// `@ai-sdk/provider` is a dependency of the SDK, not of the engine: its types are read off the mock.
type CallOptions = Parameters<MockLanguageModelV3['doStream']>[0]

// The model of a run test that only reads what the engine sends: it answers each call with one line of
// text. The factory of `vi.mock('../agents/providers.js')`, which stays in the test file.
export async function providersWithTextModel<Actual extends object>(actual: Actual, onCall: (options: CallOptions) => void, reply: () => string) {
    const { MockLanguageModelV3: Model } = await import('ai/test')
    const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
    return {
        ...actual,
        resolveModel: () => ({
            model: new Model({
                doStream: async options => {
                    onCall(options)
                    const parts = [
                        { type: 'stream-start', warnings: [] },
                        { type: 'text-start', id: '0' },
                        { type: 'text-delta', id: '0', delta: reply() },
                        { type: 'text-end', id: '0' },
                        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
                    ]
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
                },
            }),
            close: async () => {},
            quickReplies: () => [],
        }),
    }
}
