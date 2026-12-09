import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach } from 'vitest'
import { InboxSurface, type InboxEntry } from '@rerun/ui/inbox'

// The open card the InboxSurface tests click through: one question waiting, every handler a no-op.

const item: InboxEntry = { id: 's1', agentId: 'a1', agentName: 'Scout', status: 'awaiting_question', title: 'Task', message: null, updatedAt: null }

let container: HTMLDivElement
let root: Root

export function mountsInboxSurface(): void {
    beforeEach(() => {
        ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
        container = document.createElement('div')
        document.body.appendChild(container)
        root = createRoot(container)
    })

    afterEach(() => {
        act(() => root.unmount())
        container.remove()
    })
}

export const render = (props: Partial<ComponentProps<typeof InboxSurface>>) =>
    act(() => root.render(createElement(InboxSurface, { items: [item], open: true, onOpenChange: () => {}, onOpenItem: () => {}, onMarkRead: () => {}, showSettings: false, ...props })))
