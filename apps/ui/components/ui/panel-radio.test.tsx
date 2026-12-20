// @vitest-environment happy-dom
import { PanelRadioGroup, PanelRow } from '@rerun/ui/primitives'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The choices of Settings (the route of the credit, the public links, what notifies you) were rows whose
// picked one only showed as a dot: a screen reader heard three buttons, and the arrows did nothing.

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

const ROUTES = ['Global', 'Europe', 'United States'] as const

function Routes({ disabled }: { disabled?: string }) {
    const [picked, setPicked] = useState<string>('Europe')
    return (
        <PanelRadioGroup label="Route">
            {ROUTES.map(route => (
                <PanelRow key={route} title={route} checked={picked === route} disabled={disabled === route} onClick={() => setPicked(route)} />
            ))}
        </PanelRadioGroup>
    )
}

async function render(props: { disabled?: string } = {}) {
    await act(async () => root.render(createElement(Routes, props)))
    return { group: container.querySelector('[role="radiogroup"]')!, radios: () => [...container.querySelectorAll<HTMLElement>('[role="radio"]')] }
}

const checked = (radios: HTMLElement[]) => radios.map(radio => radio.getAttribute('aria-checked'))

async function press(target: HTMLElement, key: string) {
    await act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
}

describe('PanelRadioGroup', () => {
    it('is a labelled radio group whose picked row is checked and takes the tab', async () => {
        const { group, radios } = await render()
        expect(group.getAttribute('aria-label')).toBe('Route')
        expect(checked(radios())).toEqual(['false', 'true', 'false'])
        expect(radios().map(radio => radio.tabIndex)).toEqual([-1, 0, -1])
    })

    it('picks the next choice with the arrows, around the ends, and moves the focus with it', async () => {
        const { radios } = await render()
        await press(radios()[1], 'ArrowDown')
        expect(checked(radios())).toEqual(['false', 'false', 'true'])
        expect(document.activeElement).toBe(radios()[2])
        await press(radios()[2], 'ArrowDown')
        expect(checked(radios())).toEqual(['true', 'false', 'false'])
        await press(radios()[0], 'ArrowUp')
        expect(checked(radios())).toEqual(['false', 'false', 'true'])
    })

    it('skips a choice that cannot be picked', async () => {
        const { radios } = await render({ disabled: 'United States' })
        await press(radios()[1], 'ArrowDown')
        expect(checked(radios())).toEqual(['true', 'false', 'false'])
    })

    it('picks a choice with Enter or Space', async () => {
        const { radios } = await render()
        await press(radios()[0], 'Enter')
        expect(checked(radios())).toEqual(['true', 'false', 'false'])
        await press(radios()[2], ' ')
        expect(checked(radios())).toEqual(['false', 'false', 'true'])
    })
})
