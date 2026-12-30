// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { CreateCoworkerItems } from '@/components/builder/CreateCoworkerItems'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'

// happy-dom rejects the animation a menu leaves on when it folds away.
MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]

beforeEach(async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    useBuilderDialogsStore.setState({ newAgentOpen: false, libraryOpen: false, librarySlug: 'left-over' })
    await act(async () =>
        root.render(
            <DropdownMenu defaultOpen>
                <DropdownMenuTrigger>+</DropdownMenuTrigger>
                <DropdownMenuContent>
                    <CreateCoworkerItems />
                </DropdownMenuContent>
            </DropdownMenu>
        )
    )
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

it('offers a coworker from scratch, then a template', async () => {
    expect(items().map(item => item.textContent)).toEqual(['New coworker', 'Template'])
    await act(async () => items()[0].click())
    expect(useBuilderDialogsStore.getState()).toMatchObject({ newAgentOpen: true, libraryOpen: false })
})

it('opens the library on no template in particular', async () => {
    await act(async () => items()[1].click())
    expect(useBuilderDialogsStore.getState()).toMatchObject({ libraryOpen: true, librarySlug: null, newAgentOpen: false })
})
