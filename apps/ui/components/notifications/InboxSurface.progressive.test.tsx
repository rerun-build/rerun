// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionGlobalConfig } from 'motion/react'
import { InboxSurface, type InboxEntry, type RowDecisionProps } from '@rerun/ui/inbox'

const COUNT = 120
// The rest of the rows mount this long after the card opens (useDeferredRows). Timers are advanced by it
// rather than all run: a buddy's blink timer starts again for as long as a face is on the page.
const REST_OF_ROWS_DELAY_MS = 300
// The receipt of an answer, then the row folds away (WaitingList).
const RECEIPT_MS = 1400

const entry = (i: number, status = 'awaiting_question'): InboxEntry => ({
    id: `session-${i}`,
    agentId: `agent-${i % 3}`,
    agentName: `Coworker ${i % 3}`,
    status,
    title: `Task ${i}`,
    message: `Message ${i}`,
    updatedAt: new Date(Date.UTC(2026, 11, 20, 8, i)).toISOString(),
})

const items = Array.from({ length: COUNT }, (_, i) => entry(i))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    MotionGlobalConfig.skipAnimations = true
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    MotionGlobalConfig.skipAnimations = false
})

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-row-open]')]

function renderOpen(trigger: 'pill' | 'row', props: Partial<Parameters<typeof InboxSurface<InboxEntry>>[0]> = {}) {
    act(() => root.render(createElement(InboxSurface<InboxEntry>, { items, open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger, ...props })))
}

describe.each(['row', 'pill'] as const)('InboxSurface opened as a %s', trigger => {
    it('mounts the first screen of rows with the card, the rest once it has opened', () => {
        renderOpen(trigger)
        expect(rows().length).toBeGreaterThan(0)
        expect(rows().length).toBeLessThanOrEqual(12)

        act(() => vi.advanceTimersByTime(REST_OF_ROWS_DELAY_MS))
        expect(rows()).toHaveLength(COUNT)
    })

    it('shows one list, newest first, without sections', () => {
        renderOpen(trigger)
        expect(rows()[0].textContent).toContain(`Message ${COUNT - 1}`)
        expect(document.querySelector('[data-section]')).toBeNull()
    })
})

it('opens the conversation from the whole row', () => {
    const onOpenItem = vi.fn()
    renderOpen('row', { onOpenItem })
    act(() => rows()[0].click())
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ id: `session-${COUNT - 1}` }))
})

it('shows the receipt of a decision, then folds the row away and lowers the count', () => {
    const onOpenItem = vi.fn()
    function Decision({ item, onDecided }: RowDecisionProps<InboxEntry>) {
        return createElement('button', { type: 'button', 'data-decide': item.id, onClick: () => onDecided('Approved') }, 'Approve')
    }
    act(() => root.render(createElement(InboxSurface<InboxEntry>, { items: [entry(1), entry(2)], open: true, onOpenChange: () => {}, onOpenItem, showSettings: false, trigger: 'row', RowDecision: Decision })))
    act(() => document.querySelector<HTMLButtonElement>('[data-decide="session-2"]')!.click())
    expect(onOpenItem).not.toHaveBeenCalled()
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Approved')

    // happy-dom never ends an exit animation: the row is gone from the list once the count says so.
    const count = () => document.querySelector('button[aria-controls]')?.textContent
    expect(count()).toBe('Needs you2')
    act(() => vi.advanceTimersByTime(RECEIPT_MS))
    expect(count()).toBe('Needs you1')
})

it('keeps an answered row until its receipt is read, though the next read already left it out', () => {
    function Decision({ item, onHold, onDecided }: RowDecisionProps<InboxEntry>) {
        return createElement('span', null, [
            createElement('button', { key: 'send', type: 'button', 'data-send': item.id, onClick: () => onHold(true) }, 'Approve'),
            createElement('button', { key: 'sent', type: 'button', 'data-sent': item.id, onClick: () => onDecided('Approved') }, 'Sent'),
        ])
    }
    const render = (items: InboxEntry[]) => act(() => root.render(createElement(InboxSurface<InboxEntry>, { items, open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', RowDecision: Decision })))
    const count = () => document.querySelector('button[aria-controls]')?.textContent
    render([entry(1), entry(2)])
    act(() => document.querySelector<HTMLButtonElement>('[data-send="session-2"]')!.click())

    // The answer started a run: the next read no longer lists the conversation.
    render([entry(1)])
    expect(document.querySelector('[data-sent="session-2"]')).not.toBeNull()
    act(() => document.querySelector<HTMLButtonElement>('[data-sent="session-2"]')!.click())
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Approved')
    expect(count()).toBe('Needs you2')

    act(() => vi.advanceTimersByTime(RECEIPT_MS))
    expect(count()).toBe('Needs you1')
})

it('shows the new request of a conversation that asks again once the receipt of its answer is read', () => {
    function Decision({ item, onHold, onDecided }: RowDecisionProps<InboxEntry>) {
        return createElement('button', { type: 'button', 'data-decide': item.id, onClick: () => (onHold(true), onDecided('Sent: Blue')) }, item.message)
    }
    const render = (items: InboxEntry[]) => act(() => root.render(createElement(InboxSurface<InboxEntry>, { items, open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', RowDecision: Decision })))
    render([entry(1), entry(2)])
    act(() => document.querySelector<HTMLButtonElement>('[data-decide="session-2"]')!.click())

    const askedAgain = { ...entry(2), message: 'Which font?', updatedAt: new Date(Date.UTC(2026, 11, 20, 9, 0)).toISOString() }
    render([entry(1), askedAgain])
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Sent: Blue')

    const asking = () => [...document.querySelectorAll('[data-decide="session-2"]')].map(button => button.textContent)
    expect(asking()).not.toContain('Which font?')

    // happy-dom never ends an exit animation: the receipt stays in the page, faded out, beside the new buttons.
    act(() => vi.advanceTimersByTime(RECEIPT_MS))
    expect(asking()).toContain('Which font?')
    expect(document.querySelector('button[aria-controls]')?.textContent).toBe('Needs you2')
})

it('lets a row go with the list again when its answer did not go', () => {
    function Decision({ item, onHold }: RowDecisionProps<InboxEntry>) {
        return createElement('span', null, [
            createElement('button', { key: 'send', type: 'button', 'data-send': item.id, onClick: () => onHold(true) }, 'Approve'),
            createElement('button', { key: 'fail', type: 'button', 'data-fail': item.id, onClick: () => onHold(false) }, 'Fail'),
        ])
    }
    const render = (items: InboxEntry[]) => act(() => root.render(createElement(InboxSurface<InboxEntry>, { items, open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', RowDecision: Decision })))
    render([entry(1), entry(2)])
    act(() => document.querySelector<HTMLButtonElement>('[data-send="session-2"]')!.click())
    act(() => document.querySelector<HTMLButtonElement>('[data-fail="session-2"]')!.click())
    render([entry(1)])
    expect(document.querySelector('button[aria-controls]')?.textContent).toBe('Needs you1')
})

it('keeps the answers out of the button that opens the row, for a screen reader to reach them', () => {
    function Decision({ item }: RowDecisionProps<InboxEntry>) {
        return createElement('button', { type: 'button', 'data-decide': item.id }, 'Approve')
    }
    act(() => root.render(createElement(InboxSurface<InboxEntry>, { items: [entry(1)], open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', RowDecision: Decision })))
    expect(document.querySelector('[data-decide]')!.closest('[data-row-open]')).toBeNull()
    expect(document.querySelector('[role="button"]')).toBeNull()
})

it('folds a row away at once when its request was answered elsewhere', () => {
    function Decision({ item, onGone }: RowDecisionProps<InboxEntry>) {
        return createElement('button', { type: 'button', 'data-gone': item.id, onClick: onGone }, 'Approve')
    }
    act(() => root.render(createElement(InboxSurface<InboxEntry>, { items: [entry(1), entry(2)], open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', RowDecision: Decision })))
    act(() => document.querySelector<HTMLButtonElement>('[data-gone="session-2"]')!.click())
    expect(document.querySelector('[role="status"]')).toBeNull()
    expect(document.querySelector('button[aria-controls]')?.textContent).toBe('Needs you1')
})

it.each([
    [500, true],
    [300, false],
])('pins the recap on top only while a list of %ipx keeps room for rows under it', (listHeight, sticks) => {
    const heights = [vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(listHeight), vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(230)]
    renderOpen('row', { recap: { id: 'recap-1', title: 'Three things this morning', items: ['One', 'Two', 'Three'] } })
    const title = [...document.querySelectorAll('h3')].find(heading => heading.textContent === 'Three things this morning')!
    expect(title.closest('.sticky') !== null).toBe(sticks)
    for (const height of heights) height.mockRestore()
})

it('says all is settled once nothing waits', () => {
    renderOpen('row', { items: [] })
    expect(document.body.textContent).toContain('All settled')
})
