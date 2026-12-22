// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { InviteRedirect } = await import('./InviteRedirect')

const TOKEN = '3f6c2a1e-8b4d-4c0e-9a7f-1d2e3f4a5b6c'
let container: HTMLDivElement
let root: Root
let visited: string[]
let steps: string[]
const beforeSignIn = vi.fn()

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    visited = []
    steps = []
    beforeSignIn.mockReset().mockImplementation(async () => void steps.push('remembered'))
    document.cookie = 'pending_invite=; max-age=0; path=/'
    vi.spyOn(window.location, 'href', 'set').mockImplementation(url => {
        steps.push('left')
        visited.push(url)
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
})

const props = { next: `/invite/${TOKEN}`, email: 'guest@acme.test', title: 'You are invited to Acme', message: 'Sign in', beforeSignIn }

describe('InviteRedirect', () => {
    it('sends a computer to the sign-in at once, remembered first, the invitation kept in a cookie', async () => {
        await act(async () => root.render(createElement(InviteRedirect, props)))

        expect(steps).toEqual(['remembered', 'left'])
        expect(visited).toEqual([`/auth?email=guest%40acme.test&next=%2Finvite%2F${TOKEN}`])
        expect(document.cookie).toContain(`pending_invite=/invite/${TOKEN}`)
    })

    it('still sends it to the sign-in when remembering fails', async () => {
        beforeSignIn.mockRejectedValue(new Error('down'))
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        await act(async () => root.render(createElement(InviteRedirect, props)))

        expect(visited).toEqual([`/auth?email=guest%40acme.test&next=%2Finvite%2F${TOKEN}`])
    })

    it('offers the app first on a phone, remembers nothing until the browser is chosen', async () => {
        await act(async () => root.render(createElement(InviteRedirect, { ...props, next: `/invite/${TOKEN}?web=1`, appUrl: `rerun://invite/${TOKEN}` })))

        expect(visited).toEqual([])
        expect(beforeSignIn).not.toHaveBeenCalled()
        const [app, browser] = [...container.querySelectorAll('a')]
        expect(app.getAttribute('href')).toBe(`rerun://invite/${TOKEN}`)
        expect(browser.getAttribute('href')).toBe(`/auth?email=guest%40acme.test&next=%2Finvite%2F${TOKEN}%3Fweb%3D1`)
        expect(document.cookie).not.toContain('pending_invite')

        await act(async () => browser.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
        expect(steps).toEqual(['remembered', 'left'])
        expect(visited).toEqual([`/auth?email=guest%40acme.test&next=%2Finvite%2F${TOKEN}%3Fweb%3D1`])
        expect(document.cookie).toContain(`pending_invite=/invite/${TOKEN}?web=1`)
    })
})
