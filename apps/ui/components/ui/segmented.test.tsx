// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SunIcon } from '@/lib/icons'

import { Segmented, type SegmentedOption } from './segmented'

// happy-dom rejects an animation cut short by the next one.
MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

type Size = 'small' | 'default' | 'large'
const SIZES: SegmentedOption<Size>[] = [
    { value: 'small', label: 'Small' },
    { value: 'default', label: 'Default' },
    { value: 'large', label: 'Large' },
]

async function render(props: Partial<Parameters<typeof Segmented<Size>>[0]> = {}) {
    const onChange = vi.fn()
    await act(async () => root.render(createElement(Segmented<Size>, { options: SIZES, value: 'default', onChange, label: 'Chat text size', ...props })))
    const radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    return { onChange, radios, group: container.querySelector('[role="radiogroup"]')! }
}

async function press(target: HTMLElement, key: string, modifiers: KeyboardEventInit = {}) {
    await act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...modifiers })))
}

describe('Segmented', () => {
    it('is a labelled radio group that checks the chosen option', async () => {
        const { radios, group } = await render()
        expect(group.getAttribute('aria-label')).toBe('Chat text size')
        expect(radios.map(radio => radio.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    })

    it('lets only the chosen option take the tab, the first one when none is chosen', async () => {
        expect((await render()).radios.map(radio => radio.tabIndex)).toEqual([-1, 0, -1])
        const { radios } = await render({ value: null })
        expect(radios.map(radio => radio.tabIndex)).toEqual([0, -1, -1])
        expect(radios.every(radio => radio.getAttribute('aria-checked') === 'false')).toBe(true)
    })

    it('moves the choice and the focus with the left and right arrows, around the ends', async () => {
        const { radios, onChange } = await render()
        await press(radios[1], 'ArrowRight')
        expect(onChange).toHaveBeenLastCalledWith('large')
        expect(document.activeElement).toBe(radios[2])
        await press(radios[2], 'ArrowRight')
        expect(onChange).toHaveBeenLastCalledWith('small')
        await press(radios[0], 'ArrowLeft')
        expect(onChange).toHaveBeenLastCalledWith('large')
    })

    it('follows the reading direction with the arrows', async () => {
        container.style.direction = 'rtl'
        const { radios, onChange } = await render()
        await press(radios[1], 'ArrowRight')
        expect(onChange).toHaveBeenLastCalledWith('small')
        await press(radios[1], 'ArrowLeft')
        expect(onChange).toHaveBeenLastCalledWith('large')
    })

    it('lights the option under the pointer, never the chosen one', async () => {
        const { radios, group } = await render()
        const highlights = () => group.querySelectorAll('[data-slot="glide"]').length
        const point = (target: HTMLElement) => act(async () => void target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })))
        await point(radios[1])
        expect(highlights()).toBe(0)
        await point(radios[2])
        expect(highlights()).toBe(1)
    })

    it('leaves the up and down arrows to the menu around it', async () => {
        const { radios, onChange } = await render()
        await press(radios[1], 'ArrowDown')
        expect(onChange).not.toHaveBeenCalled()
    })

    it('leaves Cmd and Alt with an arrow to the browser', async () => {
        const { radios, onChange } = await render()
        await press(radios[1], 'ArrowRight', { metaKey: true })
        await press(radios[1], 'ArrowLeft', { altKey: true })
        expect(onChange).not.toHaveBeenCalled()
    })

    it('changes nothing while disabled', async () => {
        const { radios, onChange } = await render({ disabled: true })
        expect(radios.every(radio => radio.disabled)).toBe(true)
        expect(radios.some(radio => radio.hasAttribute('data-glide-row'))).toBe(false)
        await press(radios[1], 'ArrowRight')
        expect(onChange).not.toHaveBeenCalled()
    })

    it('names an option that only shows its icon', async () => {
        const { radios } = await render({ variant: 'compact', options: [{ value: 'small', label: 'Small', icon: SunIcon }, ...SIZES.slice(1)] })
        expect(radios[0].getAttribute('aria-label')).toBe('Small')
        expect(radios[0].textContent).toBe('')
    })
})
