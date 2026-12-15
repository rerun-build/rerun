import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { Options, Query, SDKUserMessage } from 'ai-sdk-provider-claude-code'

type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query

let queryFn: Promise<QueryFn> | undefined

// The SDK is the provider's own copy, so both speak to the same CLI binary.
export function sdkQuery(): Promise<QueryFn> {
    queryFn ??= (async () => {
        const fromProvider = createRequire(createRequire(import.meta.url).resolve('ai-sdk-provider-claude-code'))
        const sdk = (await import(pathToFileURL(fromProvider.resolve('@anthropic-ai/claude-agent-sdk')).href)) as { query: QueryFn }
        return sdk.query
    })()
    return queryFn
}
