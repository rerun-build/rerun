// @vitest-environment happy-dom
import type { AgentSuggestion } from '@rerun/ui/new-agent'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NewCoworker, NewCoworkerBox } from './NewCoworkerDialog'

// A new coworker in three answers, its name, its look and its Box, and nothing created before the
// last button: what reaches `onCreate` is what the person saw.

const BOXES: NewCoworkerBox[] = [
    { id: 'sales', name: 'Sales', coworkerIds: [] },
    { id: 'support', name: 'Support', coworkerIds: ['a1', 'a2'] },
]

const SUGGESTION: AgentSuggestion = { id: 'inbox-triage', title: 'Inbox Triage', description: 'Sorts your inbox', name: 'Inbox Triage', kickoff: 'Sort my inbox every morning.', apps: ['gmail'] }

let root: Root | null = null

// A step that leaves fades out before it goes, and happy-dom never ends an animation: drawn without
// motion, a step is gone the moment the next one shows.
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

async function mount(props: { boxes?: NewCoworkerBox[]; boxId?: string | null; withLook?: boolean; suggestions?: AgentSuggestion[]; modelSlot?: string } = {}) {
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
                suggestions: props.suggestions ?? [],
                catalog: null,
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

// The dialog's own title is for screen readers; the question is the coworker's.
const heading = () => document.querySelector('h2:not(.sr-only)')?.textContent
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim().startsWith(label))

async function click(label: string) {
    const target = button(label)
    expect(target, label).toBeDefined()
    await act(async () => target!.click())
    await settle()
}

async function typeName(name: string) {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(input, name)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
}

async function pickBox(name: string) {
    const card = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(item => item.textContent?.includes(name))
    expect(card, name).toBeDefined()
    await act(async () => card!.click())
    await settle()
}

describe('NewCoworkerDialog', { timeout: 20_000 }, () => {
    it('asks the name, the look, then the Box, and creates only on the last button', async () => {
        const created = await mount()
        expect(heading()).toBe("What's my name?")
        expect(button('Next')!.disabled).toBe(true)

        await typeName('  Ada  ')
        await click('Next')
        expect(heading()).toBe('How do I look?')

        await click('Next')
        expect(heading()).toBe('Where do I work?')
        expect(button('Chat with Ada')!.disabled).toBe(true)

        await pickBox('Support')
        expect(created).toEqual([])
        await click('Chat with Ada')

        expect(created).toHaveLength(1)
        expect(created[0]).toMatchObject({ name: 'Ada', spaceId: 'support', serviceSlugs: [] })
        expect(created[0].job).toBeUndefined()
        expect(created[0].look).toMatchObject({ eyes: expect.any(String), mouth: expect.any(String), color: expect.any(String) })
    })

    it('starts on the Box it was opened from, and goes back without losing the name', async () => {
        const created = await mount({ boxId: 'sales' })
        await typeName('Ada')
        await click('Next')
        await click('Back')
        expect(heading()).toBe("What's my name?")
        expect(document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!.value).toBe('Ada')
        await click('Next')
        await click('Next')
        await click('Chat with Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('takes the name, the job and the apps of a suggestion, then asks the look', async () => {
        const created = await mount({ boxes: [BOXES[0]], suggestions: [SUGGESTION] })
        const card = document.querySelector<HTMLButtonElement>('[data-pick="inbox-triage"]')!
        await act(async () => card.click())
        await settle()
        expect(heading()).toBe('How do I look?')
        await click('Next')
        await click('Chat with Inbox Triage')
        expect(created[0]).toMatchObject({ name: 'Inbox Triage', spaceId: 'sales', job: SUGGESTION.kickoff, serviceSlugs: ['gmail'], suggestionId: 'inbox-triage' })
    })

    it('does not ask the look of a white label coworker', async () => {
        const created = await mount({ boxes: [BOXES[0]], withLook: false })
        await typeName('Ada')
        await click('Next')
        expect(heading()).toBe('Where do I work?')
        await click('Chat with Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('does not ask a Box when there is none to offer', async () => {
        const created = await mount({ boxes: [] })
        await typeName('Ada')
        await click('Next')
        await click('Chat with Ada')
        expect(created[0].spaceId).toBeNull()
    })

    it('shows the model beside Next while the name is asked, and Back in its place after', async () => {
        await mount({ modelSlot: 'Model: Rerun' })
        expect(document.querySelector('[data-testid="model"]')).not.toBeNull()
        await typeName('Ada')
        await click('Next')
        expect(document.querySelector('[data-testid="model"]')).toBeNull()
        expect(button('Back')).toBeDefined()
    })
})
