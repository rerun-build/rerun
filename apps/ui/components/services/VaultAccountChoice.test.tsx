// @vitest-environment happy-dom
import type { VaultAccount } from '@rerun/contracts'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { VaultAccountChoice } from './VaultAccountChoice'

const ACCOUNTS: VaultAccount[] = ['clement-rerun', 'acme-bot', 'ops'].map((label, i) => ({ id: `item-${i}`, slug: 'github', label }))

function render(props: Partial<ComponentProps<typeof VaultAccountChoice>> = {}): HTMLElement {
    const markup = renderToStaticMarkup(createElement(VaultAccountChoice, { accounts: ACCOUNTS, icon: null, category: 'dev', attaching: null, disabled: false, error: null, onAttach: () => {}, ...props }))
    const root = document.createElement('div')
    root.innerHTML = markup
    return root
}

const radios = (root: HTMLElement) => [...root.querySelectorAll('[role="radio"]')]
const buttons = (root: HTMLElement) => [...root.querySelectorAll('button')]

describe('VaultAccountChoice', () => {
    it('lists the accounts as one choice, the first picked, under a single Use button', () => {
        const root = render()

        expect(radios(root).map(radio => radio.textContent)).toEqual(['clement-rerun', 'acme-bot', 'ops'])
        expect(radios(root).map(radio => radio.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
        expect(buttons(root).map(button => button.textContent)).toEqual(['Use clement-rerun'])
        expect(buttons(root)[0].getAttribute('data-variant')).toBe('default')
    })

    it('shows a lone account as a plain row, without a choice to make', () => {
        const root = render({ accounts: ACCOUNTS.slice(0, 1) })

        expect(radios(root)).toHaveLength(0)
        expect(root.textContent).toContain('clement-rerun')
        expect(buttons(root).map(button => button.textContent)).toEqual(['Use clement-rerun'])
    })

    it('steps its button back once the app is connected', () => {
        expect(buttons(render({ secondary: true }))[0].getAttribute('data-variant')).toBe('outline')
    })

    it('writes why the user cannot lend an account, and turns the choice off', () => {
        const root = render({ blockedReason: "You don't manage this coworker's Box" })

        expect(root.textContent).toContain("You don't manage this coworker's Box")
        expect(buttons(root)[0].hasAttribute('disabled')).toBe(true)
        expect(radios(root).every(radio => radio.getAttribute('aria-disabled') === 'true')).toBe(true)
    })

    it('spins on the account being lent and holds the whole choice meanwhile', () => {
        const root = render({ attaching: 'item-0' })

        expect(buttons(root)[0].querySelector('.animate-spin')).not.toBeNull()
        expect(buttons(root)[0].hasAttribute('disabled')).toBe(true)
        expect(radios(root).every(radio => radio.getAttribute('aria-disabled') === 'true')).toBe(true)
    })

    it('says why the loan failed', () => {
        expect(render({ error: 'The Vault could not lend it' }).textContent).toContain('The Vault could not lend it')
    })

    it('renders nothing once the Vault has no account left to lend', () => {
        expect(render({ accounts: [] }).innerHTML).toBe('')
    })
})
