// @vitest-environment happy-dom
import type { ConversationRoutineRuns } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const listed = vi.hoisted(() => ({ current: { routines: [] } as ConversationRoutineRuns }))
vi.mock('@/app/api/_actions/conversation-routine-runs.actions', () => ({ listConversationRoutineRunsAction: async () => listed.current }))

const { useRoutineRuns } = await import('./useRoutineRuns')

const routineWith = (...quiet: string[]): ConversationRoutineRuns => ({
    routines: [{ slug: 'refunds', name: 'Refunds', enabled: true, nextRunAt: null, runs: quiet.map(id => ({ id, at: '2026-12-18T10:00:00.000Z', outcome: 'nothing_new' as const, error: null })) }],
})

let root: Root
const sendingRef = { current: false }
const applied: string[][] = []
const reload = { readHistory: async () => ['marker', 'answer'], applyHistory: (messages: string[]) => void applied.push(messages), sendingRef }

function Probe({ busy }: { busy: boolean }) {
    useRoutineRuns('session-1', busy, reload)
    return null
}

const settle = () => act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
})

async function render(busy: boolean) {
    act(() => root.render(createElement(Probe, { busy })))
    await settle()
}

// A turn of the conversation, then the end of it: the hook reads the routine runs again.
async function turn() {
    await render(true)
    await render(false)
}

beforeEach(() => {
    root = createRoot(document.createElement('div'))
    sendingRef.current = false
    applied.length = 0
    listed.current = routineWith('r1')
})

afterEach(() => act(() => root.unmount()))

describe('useRoutineRuns (RER-1295)', () => {
    it('reads the transcript again once a check that found nothing new ends', async () => {
        await render(false)
        listed.current = routineWith('r1', 'r2')
        await turn()
        expect(applied).toHaveLength(1)
        await turn()
        expect(applied).toHaveLength(1)
    })

    it('leaves the transcript alone while a message is on its way, and reads it at the end of that turn', async () => {
        await render(false)
        listed.current = routineWith('r1', 'r2')
        sendingRef.current = true
        await turn()
        expect(applied).toEqual([])
        sendingRef.current = false
        await turn()
        expect(applied).toHaveLength(1)
    })
})
