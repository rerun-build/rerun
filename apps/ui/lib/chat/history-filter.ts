import { routineRefSchema, sourcesOfThreadOrigin, threadFolderFilterSchema, type RoutineRef, type SessionSource } from '@rerun/contracts'
import { z } from 'zod'

export const sessionHistoryFilterSchema = z.enum(['all', 'chats', 'automations', 'coworkers'])
export type SessionHistoryFilter = z.infer<typeof sessionHistoryFilterSchema>

export const historyCursorSchema = z.iso.datetime({ offset: true }).optional()

// `folder`: the threads of one folder, or `none` for those filed in no folder.
export const historyOptionsSchema = z.object({ routine: routineRefSchema.optional(), query: z.string().max(200).optional(), folder: threadFolderFilterSchema.optional() }).optional()
export type HistoryOptions = z.infer<typeof historyOptionsSchema>

export const AUTOMATED_SOURCES: readonly SessionSource[] = ['schedule', 'trigger']

export const isAutomatedSource = (source: SessionSource) => AUTOMATED_SOURCES.includes(source)

// The sources a filter keeps, or undefined when it keeps them all. Chats and From coworkers follow the
// origins the mobile app sorts its threads by: what another coworker opened (`call_agent`, `delegate`)
// is neither the team's chat nor a routine.
export function sourcesOf(filter: SessionHistoryFilter): SessionSource[] | undefined {
    if (filter === 'automations') return [...AUTOMATED_SOURCES]
    if (filter === 'coworkers') return sourcesOfThreadOrigin('coworker')
    if (filter === 'chats') return sourcesOfThreadOrigin('chat')
    return undefined
}

// The filter of a read that keeps the runs of one routine.
export function routineFilter(routine: RoutineRef | undefined) {
    if (!routine) return {}
    return routine.byTitle ? ({ automation_name: { isNull: true }, title: routine.name } as const) : { automation_name: routine.name }
}
