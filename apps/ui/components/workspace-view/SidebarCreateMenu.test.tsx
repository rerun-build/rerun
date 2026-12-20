// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const access = vi.hoisted(() => ({ needsMachineReason: null as string | null }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => access }))

const { SidebarCreateMenu } = await import('@/components/workspace-view/SidebarCreateMenu')
const { useBuilderDialogsStore } = await import('@/stores/builder-dialogs.store')

// happy-dom rejects the animation a menu leaves on when it folds away.
MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

async function render(newBoxReason: string | null = null) {
    await act(async () => root.render(createElement(SidebarCreateMenu, { newBoxReason })))
}

const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Create"]')!
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const item = (label: string) => items().find(element => element.textContent?.startsWith(label))

async function openWithPointer() {
    await act(async () => {
        trigger().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
}

async function press(target: HTMLElement, key: string) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
}

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    access.needsMachineReason = null
    useBuilderDialogsStore.setState({ newAgentOpen: false, newBoxOpen: false, libraryOpen: false })
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('SidebarCreateMenu', () => {
    it('offers a new coworker, a template and a new Box behind one button', async () => {
        await render()
        await openWithPointer()
        expect(items().map(element => element.textContent)).toEqual(['New coworker', 'From a template', 'New Box'])
    })

    it('opens the new coworker dialog', async () => {
        await render()
        await openWithPointer()
        await act(async () => item('New coworker')!.click())
        expect(useBuilderDialogsStore.getState().newAgentOpen).toBe(true)
    })

    it('opens the template library', async () => {
        await render()
        await openWithPointer()
        await act(async () => item('From a template')!.click())
        expect(useBuilderDialogsStore.getState().libraryOpen).toBe(true)
    })

    it('opens from the keyboard and creates a Box with Enter', async () => {
        await render()
        trigger().focus()
        await press(trigger(), 'Enter')
        expect(items()).toHaveLength(3)
        await press(item('New Box')!, 'Enter')
        expect(useBuilderDialogsStore.getState().newBoxOpen).toBe(true)
    })

    it('keeps an item it cannot use, disabled, with the reason under its name', async () => {
        access.needsMachineReason = 'The machine is paused'
        await render("Your role doesn't allow this")
        await openWithPointer()
        expect(item('New coworker')!.getAttribute('aria-disabled')).toBe('true')
        expect(item('New coworker')!.textContent).toBe('New coworkerThe machine is paused')
        expect(item('From a template')!.getAttribute('aria-disabled')).toBe('true')
        expect(item('New Box')!.textContent).toBe("New BoxYour role doesn't allow this")
        await act(async () => item('New coworker')!.click())
        expect(useBuilderDialogsStore.getState().newAgentOpen).toBe(false)
    })
})
