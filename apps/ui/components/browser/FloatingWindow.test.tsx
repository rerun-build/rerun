// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

import { FloatingWindow } from './FloatingWindow'

for (const proto of [Element.prototype, HTMLElement.prototype]) Reflect.deleteProperty(proto, 'animate')

let root: Root
const onClose = vi.fn()
const onMinimizedChange = vi.fn()
const frame = () => document.querySelector<HTMLElement>('section')!

const draw = (props: { initialSize?: { width: number; height: number } } = {}) =>
    act(async () =>
        root.render(
            <TooltipProvider>
                <FloatingWindow title="A page" icon={null} bar={null} onClose={onClose} minimized={false} onMinimizedChange={onMinimizedChange} {...props}>
                    {() => <p>content</p>}
                </FloatingWindow>
            </TooltipProvider>
        )
    )

beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(window, { innerWidth: 1440, innerHeight: 900 })
    HTMLElement.prototype.setPointerCapture = () => {}
    root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
})

describe('FloatingWindow', () => {
    it('leaves the focus where it was unless told to take it, and closes on Escape once it has it', async () => {
        await draw()
        expect(document.activeElement).toBe(document.body)
        frame().focus()
        await act(async () => void frame().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
        expect(onClose).toHaveBeenCalledOnce()
    })

    it('keeps the focus when it folds', async () => {
        await draw()
        await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Minimize"]')!.click())
        expect(onMinimizedChange).toHaveBeenCalledWith(true)
        expect(document.activeElement).toBe(frame())
    })

    it('keeps its right side in place when its left edge is pulled, and never gets too small to read', async () => {
        const onScreen = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 480, 640))
        await draw({ initialSize: { width: 480, height: 640 } })
        onScreen.mockRestore()
        const edge = document.querySelector<HTMLElement>('.cursor-ew-resize')!
        const pull = (type: string, clientX: number) => act(async () => void edge.dispatchEvent(new PointerEvent(type, { clientX, clientY: 0, pointerId: 1, bubbles: true })))
        await pull('pointerdown', 0)
        await pull('pointermove', -100)
        expect([frame().style.width, frame().style.translate]).toEqual(['580px', '-100px 0px'])
        await pull('pointermove', 400)
        expect([frame().style.width, frame().style.translate]).toEqual(['320px', '160px 0px'])
    })

    it('has no edge to pull when its width is set by what it shows', async () => {
        await draw()
        expect(document.querySelector('.cursor-ew-resize')).toBeNull()
    })
})
