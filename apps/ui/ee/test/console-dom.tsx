// The DOM of a console view under test: mounted before each test, emptied after it. Import it from a
// test file under `// @vitest-environment happy-dom`.
import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

export let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Element.prototype.scrollIntoView ??= () => {}
    // happy-dom rejects the animation a menu leaves on when it folds away. Set here, after the kit
    // has read the Reduce motion setting, which writes the same flag.
    MotionGlobalConfig.skipAnimations = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
})

export const render = (node: ReactNode) => act(async () => root.render(<TooltipProvider>{node}</TooltipProvider>))

export const clear = () => act(async () => root.render(null))

export const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]

const named = (name: string) => (candidate: HTMLButtonElement) => candidate.textContent?.trim() === name || candidate.getAttribute('aria-label') === name

export function button(name: string): HTMLButtonElement {
    const found = buttons().find(named(name))
    if (!found) throw new Error(`no button "${name}", only: ${buttons().map(candidate => candidate.textContent || candidate.getAttribute('aria-label')).join(', ')}`)
    return found
}

export const click = (element: HTMLElement) => act(async () => element.click())

// The last one: a dialog is portaled after the page.
export const lastButton = (name: string) => buttons().findLast(named(name))!

export async function type(selector: string, value: string) {
    const input = document.querySelector<HTMLInputElement>(selector)
    if (!input) throw new Error(`no field ${selector}`)
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

// The last form unless told which: a dialog is portaled after the page.
export const submit = (form: Element = [...document.querySelectorAll('form')].at(-1)!) => act(async () => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))

// A disabled button sits in a focusable wrapper whose tooltip says why.
export async function reasonOf(control: HTMLElement): Promise<string> {
    const wrapper = control.closest<HTMLElement>('span[tabindex="0"]')
    if (!wrapper) throw new Error('no reason around this control')
    await act(async () => wrapper.focus())
    const reason = document.querySelector('[role="tooltip"]')?.textContent ?? ''
    await act(async () => wrapper.blur())
    return reason
}

export const noop = () => {}
export const BRAND: Brand = { ...RERUN_BRAND, organizationId: 'o1', name: 'Nordlys', appUrl: 'https://nordlys.rerun.work' }

// A menu opens from the keyboard here: happy-dom has no pointer capture.
export async function menu(trigger: string) {
    await act(async () => void button(trigger).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
}

export function item(name: string): HTMLElement {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(candidate => candidate.textContent?.trim() === name)
    if (!found) throw new Error(`no menu item "${name}"`)
    return found
}

export const ok = async () => ({ ok: true as const })

export const isOff = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'
