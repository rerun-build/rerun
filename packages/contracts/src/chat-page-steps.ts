import { argsOf } from './chat-tool-display.js'
import type { ToolSymbol } from './chat-tool-symbol.js'
import { isRecord } from './record.js'
import { TASK_RUN_TOOL, pageStepsResultSchema, taughtTaskRefSchema, type PageStepOutcome, type PageStepProblem, type PageStepsResult } from './taught-task.js'
import { parseHubOutput, stripUntrusted, unwrapToolOutputEnvelope } from './tool-output.js'

const PAGE_STEP_TOOLS: ReadonlySet<string> = new Set(['browser_fill', TASK_RUN_TOOL])

// `pending`: asked by a call that still runs.
export type PageStepLine = Omit<PageStepOutcome, 'status'> & { status: PageStepOutcome['status'] | 'pending' }

const SYMBOLS: Record<PageStepOutcome['kind'], ToolSymbol> = { open: 'globe', click: 'pointer', fill: 'text-size', choose: 'text-size', check: 'circle-check', secret: 'lock' }
export const pageStepSymbolOf = ({ kind }: PageStepLine): ToolSymbol => SYMBOLS[kind]

const textOr = (value: unknown): string => (typeof value === 'string' ? value : '')

function askedLine(step: unknown): PageStepLine[] {
    if (!isRecord(step) || typeof step.name !== 'string') return []
    const at = { target: step.name || textOr(step.selector), status: 'pending' as const }
    if (step.action === 'click') return [{ ...at, kind: 'click' }]
    if (step.action === 'check' || step.action === 'uncheck') return [{ ...at, kind: 'check', checked: step.action === 'check' }]
    if (step.action === 'fill' && step.secret && !step.value) return [{ ...at, kind: 'secret' }]
    return step.action === 'fill' || step.action === 'choose' ? [{ ...at, kind: step.action, value: textOr(step.value) }] : []
}

function resultOf(output: unknown): PageStepsResult | undefined {
    const value = unwrapToolOutputEnvelope(output)
    return pageStepsResultSchema.safeParse(parseHubOutput(typeof value === 'string' ? stripUntrusted(value) : value)).data
}

// A run of a task the coworker was shown that something named stopped, and the task it ran.
export function stoppedTaskOf(toolName: string, input: unknown, output: unknown): { slug: string; result: PageStepsResult } | null {
    if (toolName !== TASK_RUN_TOOL || output === undefined) return null
    const task = taughtTaskRefSchema.safeParse(argsOf(input)).data
    const result = resultOf(output)
    const named = !!result && result.status !== 'done' && (!!result.cause || result.steps.some(step => step.status === 'failed'))
    return task && named ? { slug: task.slug, result } : null
}

// One line per field of a call that fills in a page: what it asks while it runs, then what became of each
// step up to where it stopped. None for a call that has nothing to show field by field: it stays one step.
export function pageStepLines(toolName: string, input: unknown, output: unknown): PageStepLine[] {
    if (!PAGE_STEP_TOOLS.has(toolName)) return []
    if (output !== undefined) return resultOf(output)?.steps ?? []
    const steps = argsOf(input)?.steps
    return Array.isArray(steps) ? steps.flatMap(askedLine) : []
}

export type PageStepCopy = (key: `pageSteps.${'checked' | 'unchecked' | 'hidden' | PageStepProblem}`, values?: Record<string, string>) => string

// What a line says beside the name of its field: what it holds now, or why it could not be done.
export function pageStepDetail({ kind, value, checked, status, problem }: PageStepLine, t: PageStepCopy): string | undefined {
    if (status === 'failed') return t(`pageSteps.${problem ?? 'blocked'}`, { kind })
    if (kind === 'secret') return t('pageSteps.hidden')
    if (kind === 'check') return t(checked ? 'pageSteps.checked' : 'pageSteps.unchecked')
    return value
}

export const pageStepStatus = ({ status }: PageStepLine): 'running' | 'done' | 'error' => (status === 'pending' ? 'running' : status === 'failed' ? 'error' : 'done')
