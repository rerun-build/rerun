import { z } from 'zod'
import { messageAuthorSchema } from './chat.js'
import { takeoverUrlSchema } from './desktop.js'

const stepBase = {
    id: z.string().min(1).max(64),
    // The field or the button as the page names it, or the site a step opens.
    target: z.string().max(300),
    // Only tells two fields of the same name apart, or finds one the page does not name.
    selector: z.string().max(1000).optional(),
    // Part of signing in: skipped while the coworker is still signed in.
    signIn: z.literal(true).optional(),
}

export const taughtStepSchema = z.discriminatedUnion('kind', [
    z.object({ ...stepBase, kind: z.literal('open'), url: z.string().max(4000) }),
    z.object({ ...stepBase, kind: z.literal('click') }),
    // `enter`: the person pressed Enter in the field, which sends the form.
    z.object({ ...stepBase, kind: z.literal('fill'), value: z.string().max(20_000), enter: z.literal(true).optional() }),
    z.object({ ...stepBase, kind: z.literal('choose'), value: z.string().max(1000) }),
    z.object({ ...stepBase, kind: z.literal('check'), checked: z.boolean() }),
    // A password: that it was typed is a step, what was typed never leaves the page.
    z.object({ ...stepBase, kind: z.literal('secret'), enter: z.literal(true).optional() }),
])
export type TaughtStep = z.infer<typeof taughtStepSchema>
export type ValueStep = Extract<TaughtStep, { value: string }>

export const hasValue = (step: TaughtStep): step is ValueStep => step.kind === 'fill' || step.kind === 'choose'

// `signedOut`: the site asks to sign in again. `notKept`: a password, which a task never holds.
export const PAGE_STEP_PROBLEMS = ['missing', 'twice', 'notOffered', 'blocked', 'signedOut', 'notKept'] as const
export type PageStepProblem = (typeof PAGE_STEP_PROBLEMS)[number]

// What became of each step done on a page, as the tools that fill one answer it and as the chat shows it.
export const pageStepOutcomeSchema = z.object({
    kind: z.enum(['open', 'click', 'fill', 'choose', 'check', 'secret']),
    target: z.string(),
    value: z.string().optional(),
    checked: z.boolean().optional(),
    status: z.enum(['done', 'failed', 'skipped']),
    // Why it failed, for the person reading; `reason` below says it at length to the model.
    problem: z.enum(PAGE_STEP_PROBLEMS).optional(),
})
export type PageStepOutcome = z.infer<typeof pageStepOutcomeSchema>

// What stopped the steps from outside the page: the screen in use, a person driving it, a site not allowed.
export const PAGE_STOP_CAUSES = ['busy', 'driving', 'otherSite'] as const
export type PageStopCause = (typeof PAGE_STOP_CAUSES)[number]

export const pageStepsResultSchema = z.object({
    status: z.enum(['done', 'stopped', 'refused']),
    steps: z.array(pageStepOutcomeSchema),
    page: z.object({ url: z.string(), title: z.string() }).optional(),
    reason: z.string().optional(),
    cause: z.enum(PAGE_STOP_CAUSES).optional(),
    // Fields were filled in and nothing was pressed since: only then is it certain.
    nothingSent: z.literal(true).optional(),
})
export type PageStepsResult = z.infer<typeof pageStepsResultSchema>

export const MAX_TAUGHT_STEPS = 300
export const TAUGHT_TASK_NAME_MAX = 120

// The steps as a person did them, and which of the values they typed are different each time.
const taughtVersionSchema = z.object({
    steps: z.array(taughtStepSchema).min(1).max(MAX_TAUGHT_STEPS),
    changing: z.array(z.string()).max(MAX_TAUGHT_STEPS),
})
export type TaughtVersion = z.infer<typeof taughtVersionSchema>

const taughtTaskName = z.string().trim().min(1).max(TAUGHT_TASK_NAME_MAX)

// `saved` is what runs. `draft` was shown and waits for the person to go through it: a task shown again
// keeps running as it was until they do.
export const taughtTaskSchema = z.object({
    slug: z.string(),
    name: taughtTaskName,
    saved: taughtVersionSchema.nullable(),
    draft: taughtVersionSchema.nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
})
export type TaughtTask = z.infer<typeof taughtTaskSchema>

export const taughtTasksListSchema = z.object({ tasks: z.array(taughtTaskSchema) })

// Saves the draft when there is one, else the task as it stands.
export const saveTaughtTaskSchema = z.object({ name: taughtTaskName, changing: z.array(z.string()).max(MAX_TAUGHT_STEPS) })
export type SaveTaughtTask = z.infer<typeof saveTaughtTaskSchema>

// Where a card with no model behind it is written: the conversation it was asked from (a new one without
// it), under the words of the person who asked.
export const cardPlaceSchema = z.object({ sessionId: z.string().min(1).optional(), message: z.string().trim().min(1).max(2000), author: messageAuthorSchema.optional() })
export type CardPlace = z.infer<typeof cardPlaceSchema>

// `again`: the task shown again, which keeps its name, its place in the routines and its card.
export const teachStartSchema = z.object({ url: takeoverUrlSchema.optional(), again: z.string().min(1).optional(), card: cardPlaceSchema })
export type TeachStart = z.infer<typeof teachStartSchema>

export const teachStateSchema = z.object({ startedAt: z.string(), steps: z.array(taughtStepSchema) })
export type TeachState = z.infer<typeof teachStateSchema>
export const teachStatusSchema = z.object({ teaching: teachStateSchema.nullable() })

// Null when nothing was done on the screen.
export const teachStoppedSchema = z.object({ task: taughtTaskSchema.nullable() })

// The call a shown task leaves in the conversation: it only names the task, whose card reads it as it stands.
export const TASK_SHOWN_TOOL = 'task_shown'
export const taughtTaskRefSchema = z.object({ slug: z.string() })

export type ChangingField = { id: string; field: string; value: string }

// The values to give a task each time, under the name of their field: a second field of the same name is
// told apart by its rank.
export function changingFields({ steps, changing }: TaughtVersion): ChangingField[] {
    const seen = new Map<string, number>()
    return steps.filter(hasValue).flatMap(({ id, target, value }) => {
        if (!changing.includes(id)) return []
        const rank = (seen.get(target) ?? 0) + 1
        seen.set(target, rank)
        return [{ id, field: rank === 1 ? target : `${target} (${rank})`, value }]
    })
}

export const TASK_RUN_TOOL = 'task_run'
export const taughtValuesSchema = z.record(z.string().max(320), z.string().max(20_000))
export type TaughtValues = z.infer<typeof taughtValuesSchema>

// The same values as a model gives them: the schema it is sent closes every object, so a free-form one
// would reach it with no key allowed.
export const namedValuesSchema = z.array(z.object({ field: z.string().max(320).describe('The name of the field.'), value: z.string().max(20_000) })).max(MAX_TAUGHT_STEPS)
export type NamedValues = z.infer<typeof namedValuesSchema>
export const valuesByField = (values: NamedValues): TaughtValues => Object.fromEntries(values.map(({ field, value }) => [field, value]))
export const namedValues = (values: TaughtValues): NamedValues => Object.entries(values).map(([field, value]) => ({ field, value }))

export const runTaughtTaskSchema = z.object({ values: taughtValuesSchema.default({}), card: cardPlaceSchema })
export type RunTaughtTask = z.infer<typeof runTaughtTaskSchema>
export const taughtRunStartedSchema = z.object({ sessionId: z.string(), toolCallId: z.string() })
export type TaughtRunStarted = z.infer<typeof taughtRunStartedSchema>
export const taughtRunSchema = z.object({ steps: z.array(pageStepOutcomeSchema), done: z.boolean() })
export type TaughtRun = z.infer<typeof taughtRunSchema>
