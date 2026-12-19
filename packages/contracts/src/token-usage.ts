import { z } from 'zod'

// What a model call, a turn and a conversation spent, as the chat's context gauge reads it. Kept apart
// from chat.ts so the conversation schemas can read it without an import cycle.

export const contextOccupancySchema = z.object({
    usedTokens: z.number(),
    maxTokens: z.number(),
})
export type ContextOccupancy = z.infer<typeof contextOccupancySchema>

export const usageSchema = z.object({
    inputTokens: z.number().optional(),
    outputTokens: z.number().optional(),
    totalTokens: z.number().optional(),
    reasoningTokens: z.number().optional(),
    cachedInputTokens: z.number().optional(),
    context: contextOccupancySchema.optional(),
})
export type Usage = z.infer<typeof usageSchema>

export const messageUsageMetadataSchema = z.object({
    provider: z.string().optional(),
    model: z.string().optional(),
    usage: usageSchema.optional(),
    // What the whole turn spent, every step of it, set when the turn ends. `usage` is the last
    // step's alone. An engine that predates it never sends it.
    turnTokens: z.number().optional(),
})
export type MessageUsageMetadata = z.infer<typeof messageUsageMetadataSchema>

// What a reopened conversation knows of its usage: the last finished run's, with the model it ran on
// (the context gauge reads its window), and the tokens every run of the conversation spent, left out
// when they could not all be read.
export const usageSeedSchema = z.object({
    usage: usageSchema,
    provider: z.string().nullable(),
    model: z.string().nullable().optional(),
    conversationTokens: z.number().optional(),
})
export type UsageSeed = z.infer<typeof usageSeedSchema>
