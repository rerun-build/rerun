import { z } from 'zod'
import { brainReaderPersonSchema } from './brain-access.js'

// The person a run works for, named by the engine on the hub calls of a run that has no signed token to
// hand back. Not signed, so it proves nobody is there: the hub holds the run to what they may do, and
// opens nothing for it.
export const RUN_PERSON_HEADER = 'x-rerun-person'

// What a machine asks the hub about someone it works for: what they may do with one of its coworkers now.
export const enginePersonRequestSchema = z.object({ personId: z.string().min(1).max(100), agentId: z.string().min(1).max(200) })

// `run`: what a run of that coworker in their name is handed, as with a message they send it. Null when
// they may not have it work. It never carries a token that speaks for them.
export const enginePersonSchema = z.object({
    computer: z.boolean(),
    run: z.object({ callableAgentIds: z.array(z.string()).optional(), permissions: z.array(z.string()), brainReader: brainReaderPersonSchema }).nullable(),
})

export type EnginePerson = z.infer<typeof enginePersonSchema>
