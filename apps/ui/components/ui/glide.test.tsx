// @vitest-environment happy-dom
import { Glide } from '@rerun/ui/primitives'
import { MotionGlobalConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const ROW_HEIGHT = 32
const AFTER_THE_GAP_MS = 120

// happy-dom rejects an animation cut short by the next one.
MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

// happy-dom lays nothing out: each row says where it stands.
function placeRows(rows: HTMLElement[]) {
    rows.forEach((row, index) => {
        Object.defineProperty(row, 'offsetTop', { configurable: true, value: index * ROW_HEIGHT })
        Object.defineProperty(row, 'offsetHeight', { configurable: true, value: ROW_HEIGHT })
    })
}

const highlights = () => [...document.querySelectorAll<HTMLElement>('[data-slot="glide"]')]
const highlightTop = () => /translateY\((\d+)px\)/.exec(highlights()[0]?.style.transform ?? '')?.[1] ?? '0'
const row = (name: string) => [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(element => element.textContent === name)!

async function wait(ms: number) {
    await act(async () => void (await new Promise(resolve => setTimeout(resolve, ms))))
}

async function render(element: ReactNode) {
    await act(async () => root.render(element))
}

async function point(target: HTMLElement, init: PointerEventInit = {}) {
    await act(async () => void target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', ...init })))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
})

function Column({ selected }: { selected?: string }) {
    return (
        <nav className="relative">
            <Glide />
            {['General', 'Members', 'Billing'].map(name => (
                <button key={name} type="button" data-glide-row={name === selected ? undefined : ''}>
                    {name}
                </button>
            ))}
        </nav>
    )
}

describe('the highlight of a navigation column', () => {
    beforeEach(async () => {
        await render(<Column selected="Billing" />)
        placeRows(['General', 'Members', 'Billing'].map(row))
    })

    it('is one highlight that moves to the row under the pointer', async () => {
        await point(row('General'))
        expect(highlights()).toHaveLength(1)
        const [first] = highlights()

        await point(row('Members'))
        await wait(AFTER_THE_GAP_MS)
        expect(highlights()).toEqual([first])
        expect(highlightTop()).toBe(String(ROW_HEIGHT))
    })

    it('goes out once the pointer leaves the list', async () => {
        await point(row('General'))
        await act(async () => void container.querySelector('nav')!.dispatchEvent(new PointerEvent('pointerleave')))
        await wait(AFTER_THE_GAP_MS)
        expect(highlights()).toHaveLength(0)
    })

    it('leaves the selected row and a finger alone', async () => {
        await point(row('Billing'))
        await point(row('General'), { pointerType: 'touch' })
        expect(highlights()).toHaveLength(0)
    })

    it('goes out when the row it lights is selected', async () => {
        await point(row('Members'))
        await render(<Column selected="Members" />)
        await wait(AFTER_THE_GAP_MS)
        expect(highlights()).toHaveLength(0)
    })

    it('goes out when a row is dragged away', async () => {
        await point(row('General'))
        await act(async () => {
            row('General').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10, buttons: 1 }))
            row('General').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 10, clientY: 30, buttons: 1 }))
        })
        await wait(AFTER_THE_GAP_MS)
        expect(highlights()).toHaveLength(0)
    })
})

describe('the highlight of a menu', () => {
    beforeEach(async () => {
        await render(
            <DropdownMenu open>
                <DropdownMenuTrigger>Open</DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuItem>Rename</DropdownMenuItem>
                    <DropdownMenuItem data-glide="off">Upgrade</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        )
    })

    it('follows the focus, in red on a destructive row', async () => {
        await act(async () => row('Rename').focus())
        expect(highlights()).toHaveLength(1)
        expect(highlights()[0].className).toContain('bg-popover-hover')

        await act(async () => row('Delete').focus())
        expect(highlights()).toHaveLength(1)
        expect(highlights()[0].className).toContain('bg-destructive/10')
    })

    it('stays off a row with a surface of its own', async () => {
        await act(async () => row('Upgrade').focus())
        await wait(AFTER_THE_GAP_MS)
        expect(highlights()).toHaveLength(0)
    })
})
