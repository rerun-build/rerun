// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROUTINE_OFFER_SETTLE_MS } from '@rerun/contracts'

// The hub writes the offer a moment after the run ends: read the instant the turn was over, it was
// never there, and the card only showed once the conversation was opened again.

const readRoutineOfferAction = vi.fn<(sessionId: string) => Promise<{ coworkerName: string } | null>>()
vi.mock('@/app/api/_actions/routine-offer.actions', () => ({ readRoutineOfferAction: (sessionId: string) => readRoutineOfferAction(sessionId), decideRoutineOfferAction: vi.fn() }))
vi.mock('@rerun/ui/chat', () => ({ RoutineOfferBlock: ({ agentName }: { agentName: string }) => createElement('p', { 'data-offer': agentName }) }))
vi.mock('motion/react', () => ({ AnimatePresence: ({ children }: { children: unknown }) => children, motion: { div: ({ children }: { children: unknown }) => createElement('div', null, children as never) } }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useBoxManageReason: () => '' }))
vi.mock('@/hooks/useCanDecideForCoworker', () => ({ useCanDecideForCoworker: () => true }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => '' }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: () => vi.fn() }))

const { RoutineOfferDock } = await import('./RoutineOfferDock')

let container: HTMLDivElement
let root: Root

const flush = () => act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
})
const render = (runStatus: string) => act(async () => root.render(createElement(RoutineOfferDock, { agentId: 'agent-1', sessionId: 'session-1', runStatus })))
const shown = () => container.querySelector('[data-offer]')?.getAttribute('data-offer') ?? null

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    readRoutineOfferAction.mockReset().mockResolvedValue(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
})

describe('RoutineOfferDock', () => {
    it('reads the offer a moment after the turn, once the hub has written it', async () => {
        await render('streaming')
        await flush()
        expect(readRoutineOfferAction).toHaveBeenCalledTimes(1)

        await render('ready')
        await flush()
        expect(readRoutineOfferAction).toHaveBeenCalledTimes(1)

        readRoutineOfferAction.mockResolvedValue({ coworkerName: 'Scout' })
        await act(async () => vi.advanceTimersByTime(ROUTINE_OFFER_SETTLE_MS))
        await flush()
        expect(readRoutineOfferAction).toHaveBeenCalledTimes(2)
        expect(shown()).toBe('Scout')
    })

    it('waits for the next turn when one starts before the read', async () => {
        await render('streaming')
        await render('ready')
        await act(async () => vi.advanceTimersByTime(ROUTINE_OFFER_SETTLE_MS - 1))
        await render('submitted')
        await act(async () => vi.advanceTimersByTime(ROUTINE_OFFER_SETTLE_MS))
        await flush()
        expect(readRoutineOfferAction).toHaveBeenCalledTimes(1)
    })
})
