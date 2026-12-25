import { z } from 'zod'

// A template as the phone's library lists it: enough to pick one and install it. `category` stays a
// string, so a category added later never fails a build that does not know it. `agentNames`: the
// coworkers it installs, in order; none, and it cannot be installed yet.
export const libraryTemplateSummarySchema = z.object({
    slug: z.string(),
    title: z.string(),
    tagline: z.string(),
    category: z.string(),
    featured: z.boolean(),
    agentNames: z.array(z.string()),
    cardImageLightUrl: z.string().nullable(),
    cardImageDarkUrl: z.string().nullable(),
})
export type LibraryTemplateSummary = z.infer<typeof libraryTemplateSummarySchema>

export const templateInstallRequestSchema = z.object({ spaceId: z.string().uuid() })

// What an install keeps switched off, for whoever installs beside a system still running (an agency at
// a client's): every routine, or every webhook, of the coworkers it lands arrives off, the ones their
// author left on included, and none of that kind turns on when their setup ends. Left out, they turn on
// as they always have.
export const templateKeepOffSchema = z.object({
    keepRoutinesOff: z.boolean().optional().describe('Every scheduled task of its coworkers arrives switched off and stays off once their setup ends, until somebody switches it on. Defaults to false.'),
    keepWebhooksOff: z.boolean().optional().describe('Every webhook of its coworkers arrives switched off and stays off once their setup ends, until somebody switches it on. Defaults to false.'),
})
export type TemplateKeepOff = z.infer<typeof templateKeepOffSchema>

// What an install left: the coworkers it created, `inactive` of them switched off because the plan had
// no slot left (installed and complete, they run once a slot frees up), the ones that failed, and
// `alreadyInstalled` when the workspace had them already (`agentIds` are then those).
export const templateInstallOutcomeSchema = z.object({
    imported: z.number().int(),
    inactive: z.number().int(),
    agentIds: z.array(z.string()),
    failed: z.array(z.object({ name: z.string(), error: z.string() })),
    warnings: z.array(z.string()),
    alreadyInstalled: z.boolean(),
})
export type TemplateInstallOutcome = z.infer<typeof templateInstallOutcomeSchema>

export type InstallProblemsCopy = (key: 'notImported' | 'inactiveCount', values: Record<string, string | number>) => string

// What an install leaves for the person to know, on the web and the phone alike: the coworkers switched
// off for want of a slot first (they look installed and will do nothing), then those that failed, then
// the server's warnings.
export function installProblems(outcome: Pick<TemplateInstallOutcome, 'inactive' | 'failed' | 'warnings'>, t: InstallProblemsCopy): string[] {
    const problems = [...outcome.failed.map(failure => t('notImported', { name: failure.name })), ...outcome.warnings]
    if (outcome.inactive > 0) problems.unshift(t('inactiveCount', { count: outcome.inactive }))
    return problems
}
