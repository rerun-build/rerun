// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StepGroupItem } from './StepGroup'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('./StepRow', () => ({ StepGlyph: () => null }))
// Each icon of the stack writes its layout props on the element, where the test reads them.
vi.mock('motion/react', async original => {
    const actual = await original<typeof import('motion/react')>()
    const recorded = (tag: string) =>
        function RecordedMotion({ layout, layoutDependency, children }: { layout?: unknown; layoutDependency?: unknown; children?: ReactNode }) {
            return createElement(tag, { 'data-layout': JSON.stringify(layout ?? null), 'data-layout-dependency': JSON.stringify(layoutDependency ?? null) }, children)
        }
    const byTag = new Map<string, ReturnType<typeof recorded>>()
    const componentOf = (tag: string) => byTag.get(tag) ?? byTag.set(tag, recorded(tag)).get(tag)!
    return { ...actual, AnimatePresence: ({ children }: { children?: ReactNode }) => children, motion: new Proxy({}, { get: (_, tag: string) => componentOf(tag) }) }
})

const { StepGroup } = await import('./StepGroup')

const step = (key: string, tool: string): StepGroupItem => ({ key, iconProps: { src: `/icons/${tool}.svg` }, node: null, status: 'done' })

let container: HTMLDivElement
let root: Root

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

function layoutDependencies(items: StepGroupItem[]) {
    act(() => root.render(createElement(StepGroup, { items })))
    // The pill moves with its layout as well: the icons inside it are what is read.
    return [...container.querySelectorAll('[data-layout="true"] [data-layout="true"]')].map(icon => icon.getAttribute('data-layout-dependency'))
}

// RER-1389: a reply being written renders its steps again on every update. An icon animated by its
// layout with nothing to depend on made motion measure the whole page each time, while the user typed.
describe('the tool stack of a run of steps', () => {
    it('keeps the layout of its icons still while the tools stay the same', () => {
        const before = layoutDependencies([step('a', 'search'), step('b', 'mail')])
        const after = layoutDependencies([step('a', 'search'), step('b', 'mail'), step('c', 'search')])

        expect(before).toHaveLength(2)
        expect(before.every(dependency => dependency !== 'null')).toBe(true)
        expect(after).toEqual(before)
    })

    it('moves its icons again when a new tool joins the stack', () => {
        const before = layoutDependencies([step('a', 'search')])
        const after = layoutDependencies([step('a', 'search'), step('b', 'mail')])

        expect(after).toHaveLength(2)
        expect(after[0]).not.toEqual(before[0])
    })
})
