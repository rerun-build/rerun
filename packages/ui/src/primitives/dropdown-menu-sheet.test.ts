// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'

// happy-dom rejects the animation a menu leaves on when it folds away.
MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    document.body.innerHTML = ''
})

async function renderMenu(sheet: boolean) {
    await act(async () =>
        root.render(
            createElement(
                DropdownMenu,
                { defaultOpen: true, modal: false },
                createElement(DropdownMenuTrigger, null, 'Acme'),
                createElement(DropdownMenuContent, { sheet, 'aria-label': 'Workspace menu', className: 'rows', sheetClassName: 'surface' }, createElement(DropdownMenuItem, null, 'Settings')),
            ),
        ),
    )
}

const menu = () => document.querySelector<HTMLElement>('[role="menu"]')

describe('DropdownMenuContent sheet', () => {
    it('comes up as a sheet named by its own label, its rows in its body', async () => {
        await renderMenu(true)
        const sheet = menu()!
        expect(sheet.hasAttribute('data-menu-sheet')).toBe(true)
        expect(sheet.getAttribute('aria-label')).toBe('Workspace menu')
        expect(sheet.hasAttribute('aria-labelledby')).toBe(false)
        expect(sheet.classList.contains('surface')).toBe(true)
        expect(sheet.querySelector('.rows [role="menuitem"]')?.textContent).toBe('Settings')
    })

    it('holds the page behind it still, though the menu is not modal', async () => {
        await renderMenu(true)
        expect(document.body.hasAttribute('data-scroll-locked')).toBe(true)
    })

    it('stays a menu beside its trigger otherwise', async () => {
        await renderMenu(false)
        const dropdown = menu()!
        expect(dropdown.hasAttribute('data-menu-sheet')).toBe(false)
        expect(dropdown.classList.contains('rows')).toBe(true)
        expect(dropdown.getAttribute('aria-labelledby')).toBeTruthy()
        expect(document.body.hasAttribute('data-scroll-locked')).toBe(false)
    })
})
