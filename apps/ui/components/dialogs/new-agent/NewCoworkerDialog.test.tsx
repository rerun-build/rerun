// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NewCoworker, NewCoworkerBox } from './NewCoworkerDialog'

// A new coworker on one page, its look, its name and its Box, and nothing created before Create: what
// reaches `onCreate` is what the person saw.

const BOXES: NewCoworkerBox[] = [
    { id: 'sales', name: 'Sales' },
    { id: 'support', name: 'Support' },
]

let root: Root | null = null

// happy-dom never ends an animation: drawn without motion, what leaves is gone at once.
vi.mock('motion/react', async importOriginal => {
    const { createElement: h, forwardRef } = await import('react')
    const MOTION_PROPS = new Set(['initial', 'animate', 'exit', 'transition', 'layout', 'custom', 'variants', 'mode'])
    const plain = (tag: string) => forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => h(tag, { ...Object.fromEntries(Object.entries(props).filter(([key]) => !MOTION_PROPS.has(key))), ref }))
    const tags = new Map<string, ReturnType<typeof plain>>()
    const motion = new Proxy({}, { get: (_, tag: string) => tags.get(tag) ?? tags.set(tag, plain(tag)).get(tag) })
    return { ...(await importOriginal<object>()), AnimatePresence: ({ children }: { children: unknown }) => children, motion, useReducedMotion: () => true }
})

afterEach(async () => {
    await act(async () => root?.unmount())
    root = null
    document.body.innerHTML = ''
})

async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => new Promise(resolve => setTimeout(resolve, 0)))
}

async function mount(props: { boxes?: NewCoworkerBox[]; boxId?: string | null; withLook?: boolean; modelSlot?: string } = {}) {
    const { NewCoworkerDialog } = await import('./NewCoworkerDialog')
    const created: NewCoworker[] = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
        root!.render(
            createElement(NewCoworkerDialog, {
                open: true,
                onOpenChange: () => {},
                boxes: props.boxes ?? BOXES,
                boxId: props.boxId,
                withLook: props.withLook,
                modelSlot: props.modelSlot ? createElement('span', { 'data-testid': 'model' }, props.modelSlot) : undefined,
                onCreate: coworker => void created.push(coworker),
                onBrowseTemplates: () => {},
            })
        )
    })
    await settle()
    return created
}

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim().startsWith(label) || item.getAttribute('aria-label') === label)

async function click(label: string) {
    const target = button(label)
    expect(target, label).toBeDefined()
    await act(async () => target!.click())
    await settle()
}

async function typeName(name: string) {
    const input = document.querySelector<HTMLInputElement>('input[placeholder="Ada"]')!
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(input, name)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
}

async function pickBox(name: string) {
    const pill = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(item => item.textContent?.includes(name))
    expect(pill, name).toBeDefined()
    await act(async () => pill!.click())
    await settle()
}

describe('NewCoworkerDialog', { timeout: 20_000 }, () => {
    it('asks everything on one page and creates only on Create', async () => {
        const created = await mount()
        expect(button('Create')!.disabled).toBe(true)
        await typeName('  Ada  ')
        expect(button('Create Ada')!.disabled).toBe(true)
        await pickBox('Support')
        expect(created).toEqual([])
        await click('Create Ada')
        expect(created).toHaveLength(1)
        expect(created[0]).toMatchObject({ name: 'Ada', spaceId: 'support' })
        expect(created[0].look).toMatchObject({ eyes: expect.any(String), mouth: expect.any(String), color: expect.any(String) })
    })

    it('wears the colour picked in the short row', async () => {
        const created = await mount({ boxId: 'sales' })
        await click('Orange')
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].look.color).toBe('#ff6a13')
    })

    it('draws another look with the die', async () => {
        const created = await mount({ boxId: 'sales' })
        await click('Another look at random')
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].look.material).toEqual(expect.any(String))
    })

    it('starts on the Box it was opened from', async () => {
        const created = await mount({ boxId: 'sales' })
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('hides the pills of a single Box and picks it', async () => {
        const created = await mount({ boxes: [BOXES[0]] })
        expect(document.querySelector('[role="radiogroup"][aria-label="Box"]')).toBeNull()
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('does not ask the look of a white label coworker', async () => {
        await mount({ boxes: [BOXES[0]], withLook: false })
        expect(button('Another look at random')).toBeUndefined()
        expect(button('Face and sticker')).toBeUndefined()
    })

    it('does not ask a Box when there is none to offer', async () => {
        const created = await mount({ boxes: [] })
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBeNull()
    })

    it('shows the model on its own row', async () => {
        await mount({ modelSlot: 'Rerun' })
        expect(document.querySelector('[data-testid="model"]')).not.toBeNull()
        expect(document.body.textContent).toContain('Model')
    })
})
