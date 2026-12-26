// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MotionGlobalConfig } from 'motion/react'
import { InboxSurface, type InboxEntry } from '@rerun/ui/inbox'

const entry = (i: number): InboxEntry => ({ id: `session-${i}`, agentId: 'a1', agentName: 'Scout', status: 'awaiting_connector', title: `Task ${i}`, message: 'Set up gmail', updatedAt: new Date(Date.UTC(2026, 11, 20, 8, i)).toISOString() })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    MotionGlobalConfig.skipAnimations = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    MotionGlobalConfig.skipAnimations = false
})

const render = (props: Partial<Parameters<typeof InboxSurface<InboxEntry>>[0]>) =>
    act(() => root.render(createElement(InboxSurface<InboxEntry>, { items: [entry(1), entry(2)], open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, trigger: 'row', ...props })))
const markReadButtons = () => [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Mark as read"]')]
const count = () => document.querySelector('button[aria-controls]')?.textContent

it('puts a request aside from its row, folds the row away at once and lowers the count', () => {
    const onMarkRead = vi.fn()
    const onOpenItem = vi.fn()
    render({ onMarkRead, onOpenItem })
    expect(count()).toBe('Needs you2')
    act(() => markReadButtons()[0].click())
    expect(onMarkRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-2' }))
    expect(onOpenItem).not.toHaveBeenCalled()
    expect(count()).toBe('Needs you1')
})

it('has no mark-as-read on a row without the handler', () => {
    render({})
    expect(markReadButtons()).toEqual([])
})

it('holds the action the app brings beside Preferences', () => {
    render({ headerAction: createElement('button', { 'data-mark-all': true }) })
    expect(document.querySelector('[data-mark-all]')).not.toBeNull()
})
