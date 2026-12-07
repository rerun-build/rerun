import { z } from 'zod'

// The `data` of a `data-compaction` chat part. The counts come only with `done`, and the CLI's own
// compaction reports no `messagesCompacted`.
const compactionDataSchema = z.object({
    status: z.enum(['running', 'done', 'error']),
    messagesCompacted: z.number().optional(),
    tokensRecovered: z.number().optional(),
})
export type CompactionData = z.infer<typeof compactionDataSchema>

export function readCompactionData(value: unknown): CompactionData | null {
    const parsed = compactionDataSchema.safeParse(value)
    return parsed.success ? parsed.data : null
}
