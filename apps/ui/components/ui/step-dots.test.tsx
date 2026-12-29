// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { StepDots } from './step-dots'

let container: HTMLDivElement
let root: Root
const onSelect = vi.fn()

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onSelect.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

function render(props: Pick<ComponentProps<typeof StepDots>, 'count' | 'current'> & Partial<ComponentProps<typeof StepDots>>) {
    act(() => root.render(createElement(StepDots, { answered: [], onSelect, ...props })))
}

const dots = () => container.querySelectorAll('[aria-label^="Go to step"]')
const arrow = (label: 'Previous step' | 'Next step') => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!

describe('StepDots', () => {
    it('draws one dot per step up to six', () => {
        render({ count: 6, current: 2 })
        expect(dots()).toHaveLength(6)
        expect(container.textContent).toBe('')
    })

    it('counts the steps past six, so its width no longer grows with them', () => {
        render({ count: 7, current: 2 })
        expect(dots()).toHaveLength(0)
        expect(container.textContent).toBe('3 / 7')
        act(() => arrow('Next step').click())
        act(() => arrow('Previous step').click())
        expect(onSelect.mock.calls).toEqual([[3], [1]])
    })

    it('stops at both ends, at the last reachable step and while disabled', () => {
        const locked = () => [arrow('Previous step').disabled, arrow('Next step').disabled]
        render({ count: 41, current: 0 })
        expect(locked()).toEqual([true, false])
        render({ count: 41, current: 40 })
        expect(locked()).toEqual([false, true])
        render({ count: 41, current: 5, reachable: 5 })
        expect(locked()).toEqual([false, true])
        render({ count: 41, current: 5, disabled: true })
        expect(locked()).toEqual([true, true])
    })
})
