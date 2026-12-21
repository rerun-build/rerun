// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
// The menu rendered open, as a plain list: what it says is under test, not how Radix opens it.
vi.mock('@/components/ui/dropdown-menu', () => {
    const passThrough = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
    return {
        DropdownMenu: passThrough,
        DropdownMenuTrigger: passThrough,
        DropdownMenuContent: passThrough,
        DropdownMenuLabel: ({ children }: { children?: ReactNode }) => createElement('p', { 'data-slot': 'label' }, children),
        DropdownMenuItem: ({ children, onSelect }: { children?: ReactNode; onSelect?: () => void }) => createElement('button', { onClick: onSelect }, children),
    }
})

const { ScreenAccessActions } = await import('./ScreenAccessActions')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

// RER-1540: a longer yes keeps every window of the app, and the menu says so above its durations.
describe('the longer yes of a screen card', () => {
    it('names the app it keeps above the durations', async () => {
        const onAllow = vi.fn()
        act(() => root.render(createElement(ScreenAccessActions, { app: 'Chrome', disabled: false, onDeny: vi.fn(), onAllow })))
        expect(container.querySelector('[data-slot="label"]')?.textContent).toBe('All Chrome windows')
        const always = [...container.querySelectorAll('button')].find(element => element.textContent === 'Always')
        await act(async () => always?.click())
        expect(onAllow).toHaveBeenCalledWith('always')
    })
})
