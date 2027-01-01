// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EngineRun } from '@/lib/engine/types'
import type { TaskOutcome } from '@/lib/schedules/outcomes'
import { LINEAR_BUDGET_MS } from '@/test/time-budget'

const actions = vi.hoisted(() => ({ output: null as ((text: string) => void) | null }))

vi.mock('motion/react', async () => (await import('@/test/motion-mock')).motionMock())
vi.mock('@/app/api/_actions/agent-routines.actions', () => ({
    listScriptRunsAction: async () => [{ id: 'run-1', status: 'done', exitCode: 0, startedAt: '2026-12-26T08:00:00Z' } as unknown as EngineRun],
    getScriptRunOutputAction: () => new Promise<string>(resolve => (actions.output = resolve)),
}))

vi.mock('@/components/computers/ComputerSelect', () => ({
    ComputerSelect: ({ onChange }: { onChange: (runsOn: string | null) => void }) => createElement('button', { 'data-testid': 'computer', onClick: () => onChange('mac') }),
}))
vi.mock('@/components/ui/select', () => {
    const Plain = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
    return { Select: Plain, SelectContent: Plain, SelectTrigger: Plain, SelectValue: () => null, SelectItem: ({ value, children }: { value: string; children: ReactNode }) => createElement('div', { 'data-limit': value }, children) }
})

const { newScriptDraft, ScriptFields, ScriptLastRunCard, ScriptOutcomeFooter } = await import('./ScriptRoutine')
type ScriptDraft = ReturnType<typeof newScriptDraft>

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    actions.output = null
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

async function cardPrinting(output: string): Promise<number> {
    await act(async () => root.render(createElement(ScriptLastRunCard, { agentId: 'agent-1', slug: 'sync-prices', onShowHistory: () => {} })))
    await act(async () => {})
    const started = performance.now()
    await act(async () => actions.output!(output))
    return performance.now() - started
}

describe('ScriptLastRunCard', () => {
    it('shows the last lines the run printed, without the line breaks it ended on', async () => {
        await cardPrinting('one\ntwo\nthree\nfour\n\n')
        expect(container.querySelector('pre')?.textContent).toBe('…\ntwo\nthree\nfour')
    })

    it('reads an output of line breaks that ends on a word in one pass', async () => {
        expect(await cardPrinting('\n'.repeat(100_000) + 'x')).toBeLessThan(LINEAR_BUDGET_MS)
    })
})

describe('ScriptOutcomeFooter', () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
    const footer = async (lastStartedAt: string | null, outcome?: TaskOutcome) => {
        await act(async () => root.render(createElement(ScriptOutcomeFooter, { outcome, lastStartedAt })))
        return container.textContent
    }

    it('says when a script last started once its end is too old for the recent runs', async () => {
        expect(await footer(daysAgo(3))).toMatch(/^Last run · 3\s?d$/)
        expect(await footer(null)).toBe('Never ran')
    })

    it('says when a script someone stopped last started, the engine having recorded that start or not', async () => {
        const stopped: TaskOutcome = { runId: 'run-1', sessionId: '', status: 'cancelled', startedAt: daysAgo(2), finishedAt: daysAgo(1), exitCode: null }
        expect(await footer(null, stopped)).toMatch(/^Last run · 2\s?d$/)
        expect(await footer(daysAgo(5), stopped)).toMatch(/^Last run · 2\s?d$/)
    })
})

describe('ScriptFields, how long a command may run', () => {
    const onScript = vi.fn<(next: ScriptDraft) => void>()
    const limitsOf = async (script: Partial<ScriptDraft>, longLimits: boolean) => {
        await act(async () => root.render(createElement(ScriptFields, { script: { ...newScriptDraft(), ...script }, onScript, longLimits, command: '', onCommand: () => {}, onInstructionInstead: () => {} })))
        return [...container.querySelectorAll('[data-limit]')].map(item => Number(item.getAttribute('data-limit')))
    }

    it('offers more than an hour and no limit only on a machine that can keep them', async () => {
        expect(await limitsOf({}, true)).toEqual([60, 300, 900, 3600, 21_600, 86_400, 0])
        expect(await limitsOf({}, false)).toEqual([60, 300, 900, 3600])
        expect(await limitsOf({ runsOn: 'mac' }, true)).toEqual([60, 300, 900, 3600])
    })

    it('keeps a limit already saved in the list', async () => {
        expect(await limitsOf({ timeoutSec: 0 }, false)).toEqual([60, 300, 900, 3600, 0])
    })

    it('comes back to an hour when the command moves to a computer', async () => {
        await limitsOf({ timeoutSec: 0 }, true)
        await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="computer"]')!.click())
        expect(onScript).toHaveBeenCalledWith(expect.objectContaining({ runsOn: 'mac', folder: '', timeoutSec: 3600 }))
    })
})
