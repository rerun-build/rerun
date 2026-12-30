// @vitest-environment happy-dom
import { act, createElement, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PanelGrid, PanelList } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { TooltipProvider } from '@/components/ui/tooltip'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

async function render(element: ReactNode) {
    await act(async () => root.render(createElement(TooltipProvider, null, element)))
}

function Controlled({ children, initial = false, disabledReason }: { children?: ReactNode; initial?: boolean; disabledReason?: string }) {
    const [on, setOn] = useState(initial)
    return (
        <PanelList>
            <PanelToggle title="Sounds" description="When a reply lands" checked={on} onCheckedChange={setOn} disabledReason={disabledReason}>
                {children}
            </PanelToggle>
        </PanelList>
    )
}

const switchElement = () => container.querySelector<HTMLButtonElement>('button[role="switch"]')!

describe('PanelToggle', () => {
    it('moves its switch from a click on its title', async () => {
        await render(<Controlled />)
        expect(switchElement().getAttribute('aria-checked')).toBe('false')
        await act(async () => container.querySelector('label')!.click())
        expect(switchElement().getAttribute('aria-checked')).toBe('true')
    })

    it('names its switch after its title and describes it with its line', async () => {
        await render(<Controlled />)
        const control = switchElement()
        expect(document.getElementById(control.getAttribute('aria-labelledby')!)?.textContent).toBe('Sounds')
        expect(document.getElementById(control.getAttribute('aria-describedby')!)?.textContent).toBe('When a reply lands')
    })

    it('opens what it holds only once it is on', async () => {
        await render(<Controlled>{<input aria-label="Volume" />}</Controlled>)
        expect(container.querySelector('input[aria-label="Volume"]')).toBeNull()
        await act(async () => switchElement().click())
        expect(container.querySelector('input[aria-label="Volume"]')).not.toBeNull()
    })

    it('keeps its switch still when it says why', async () => {
        await render(<Controlled disabledReason="Only an admin can change it" />)
        expect(switchElement().disabled).toBe(true)
        expect(container.querySelector('[data-slot="disabled-reason"]')).not.toBeNull()
    })
})

describe('PanelRow', () => {
    it('draws its own block alone, and a line of the block in a list', async () => {
        await render(<PanelRow title="Alone" />)
        const alone = container.firstElementChild as HTMLElement
        expect(alone.className).toContain('rounded-xl')

        await render(
            <PanelList>
                <PanelRow title="First" />
                <PanelRow title="Second" />
            </PanelList>
        )
        const rows = container.firstElementChild!.children
        expect(rows).toHaveLength(2)
        expect((rows[0] as HTMLElement).className).not.toContain('rounded-xl')
    })

    it('becomes a tile in a grid', async () => {
        await render(
            <PanelGrid>
                <PanelToggle title="Browser" checked onCheckedChange={() => {}} />
            </PanelGrid>
        )
        expect(container.querySelector('.rounded-xl.p-4')).not.toBeNull()
    })

    it.each(['Enter', ' '])('answers the key %j pressed on itself, and leaves it to the button it carries', async key => {
        const open = vi.fn()
        await render(<PanelRow title="Studio Mac" onClick={open} actions={<button type="button">Link</button>} />)
        const press = async (target: Element) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
            await act(async () => target.dispatchEvent(event))
            return event
        }

        const onButton = await press(container.querySelector('button')!)
        expect(open).not.toHaveBeenCalled()
        expect(onButton.defaultPrevented).toBe(false)

        const onRow = await press(container.querySelector('[role="button"]')!)
        expect(open).toHaveBeenCalledTimes(1)
        expect(onRow.defaultPrevented).toBe(true)
    })
})
