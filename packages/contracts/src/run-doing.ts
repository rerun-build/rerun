import { z } from 'zod'

import { hitlKindOf } from './chat-hitl.js'
import { labelInputOf, toolActivityOf, toolLabelOf, type ToolCopy } from './chat-tool-display.js'
import { stripBridgePrefix } from './chat-tool-name.js'
import { toolGestureOf, type CoworkerAct } from './coworker-act.js'

// What a run is doing right now, for a list that shows a conversation at work without reading its stream.
// `input` holds only the values the label of the tool reads: never a whole command, a path or a query.
export const runDoingSchema = z.discriminatedUnion('phase', [
    z.object({ phase: z.literal('thinking') }),
    z.object({ phase: z.literal('writing') }),
    z.object({ phase: z.literal('tool'), tool: z.string(), input: z.record(z.string(), z.string()).optional() }),
])
export type RunDoing = z.infer<typeof runDoingSchema>

// What the engine answers, by its own conversation ids.
export const liveRunsSchema = z.object({ runs: z.array(z.object({ sessionId: z.string(), doing: runDoingSchema })) })
export type LiveRun = z.infer<typeof liveRunsSchema>['runs'][number]

// What the hub answers, by the ids its lists carry. A thread at work the machine says nothing of is left out.
export const threadActivitiesSchema = z.object({ activities: z.array(z.object({ threadId: z.string(), doing: runDoingSchema })) })
export type ThreadActivities = z.infer<typeof threadActivitiesSchema>

// The same for a whole list of coworkers: what each one is doing in its most recent conversation at work.
export const teamActivitiesSchema = z.object({ activities: z.array(z.object({ agentId: z.string(), doing: runDoingSchema })) })
export type TeamActivities = z.infer<typeof teamActivitiesSchema>

// One line of a list (a thread, a coworker) and what is being done there.
export type KnownDoing = { id: string; doing: RunDoing }
export type HeldActivity = KnownDoing & { missed?: true }

// What a screen keeps showing after an answer (null: the read failed). A run leaves the answer a moment before
// its line says it is over, and a read can fail once: what was known holds for one more answer, then goes.
export function holdActivities(held: readonly HeldActivity[], answer: readonly KnownDoing[] | null): readonly HeldActivity[] {
    const told: readonly HeldActivity[] = answer ?? []
    const missed = held.filter(item => !item.missed && !told.some(({ id }) => id === item.id))
    const next = [...told, ...missed.map((item): HeldActivity => ({ ...item, missed: true }))]
    return JSON.stringify(held) === JSON.stringify(next) ? held : next
}

// A question put to the person ends the turn: until it does, the coworker is seen thinking.
export function doingOfTool(toolName: string, input: unknown): RunDoing {
    const tool = stripBridgePrefix(toolName)
    if (hitlKindOf(tool)) return { phase: 'thinking' }
    const read = labelInputOf(tool, input)
    return read ? { phase: 'tool', tool, input: read } : { phase: 'tool', tool }
}

export type ThreadActivity = { act: CoworkerAct; label: string }

const livePlaces = new Map<string, { phase: number; cards: number }>()

function widestGapMiddle(phases: readonly number[]): number {
    const sorted = [...phases].sort((a, b) => a - b)
    if (sorted.length === 0) return 0
    const gaps = sorted.map((from, i) => ({ from, width: (sorted[i + 1] ?? sorted[0]! + 1) - from }))
    const widest = gaps.reduce((best, gap) => (gap.width > best.width ? gap : best))
    return (widest.from + widest.width / 2) % 1
}

// Where the card of a running conversation stands in its movements, 0 to 1: as far as can be from the other
// running ones, where a hash of their id often put two in unison. The place is the conversation's: a screen
// left mounted under another draws the same ones again. `release` gives it back with its last card.
export function takeLivePhase(threadId: string): { phase: number; release: () => void } {
    const place = livePlaces.get(threadId) ?? { phase: widestGapMiddle([...livePlaces.values()].map(({ phase }) => phase)), cards: 0 }
    place.cards += 1
    livePlaces.set(threadId, place)
    return {
        phase: place.phase,
        release: () => {
            place.cards -= 1
            if (place.cards === 0) livePlaces.delete(threadId)
        },
    }
}

type DoingCopy = { tools: ToolCopy; thinking: string; writing: string; runningTool: (tool: string) => string }

export function activityOfDoing(doing: RunDoing, { tools, thinking, writing, runningTool }: DoingCopy): ThreadActivity {
    if (doing.phase === 'thinking') return { act: 'thinking', label: thinking }
    if (doing.phase === 'writing') return { act: 'writing', label: writing }
    const { tool, input } = doing
    return { act: toolGestureOf(tool, input), label: toolActivityOf(tool, input, tools) ?? runningTool(toolLabelOf(tool, input, tools)) }
}
