// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSidebarList } from '@/lib/sidebar-list'

const workspace = vi.hoisted(() => ({ view: 'simple' }))
vi.mock('@/components/workspace-view/WorkspaceViewProvider', () => ({ useWorkspaceView: () => workspace }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { SidebarListField } = await import('./SidebarListField')

let container: HTMLDivElement
let root: Root

function Probe() {
    return createElement('output', null, useSidebarList())
}

const render = () => act(async () => root.render(createElement('div', null, createElement(SidebarListField), createElement(Probe))))
const option = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(button => button.textContent === label)
const list = () => container.querySelector('output')?.textContent

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    workspace.view = 'simple'
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
})

describe('SidebarListField', () => {
    it('lists the coworkers until the person picks the conversations, on this device', async () => {
        await render()
        expect(option('Coworkers')?.getAttribute('aria-checked')).toBe('true')
        expect(list()).toBe('coworkers')
        await act(async () => option('Conversations')!.click())
        expect(list()).toBe('conversations')
        expect(localStorage.getItem('rerun:sidebar-list')).toBe('conversations')
        await act(async () => option('Coworkers')!.click())
        expect(list()).toBe('coworkers')
        expect(localStorage.getItem('rerun:sidebar-list')).toBeNull()
    })

    it('is not offered on the Board, which has no such list', async () => {
        workspace.view = 'board'
        await render()
        expect(option('Conversations')).toBeUndefined()
    })
})
