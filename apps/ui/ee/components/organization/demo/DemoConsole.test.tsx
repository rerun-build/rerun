// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountsConsoleView, render, text } from '../console-view.harness'

// The demo of the console that rerun.build frames is the console's own views: a view that changes without
// its demo fails here, in the pull request that changes it, rather than on the site afterwards.

let search = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/demo/console', useSearchParams: () => search }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { DemoConsole, DEMO_CONSOLE_PAGES } = await import('./DemoConsole')
const { DemoSteps, DEMO_STEPS } = await import('./DemoSteps')
const { ORGANIZATION, WORKSPACES } = await import('./fixtures')

mountsConsoleView()

const requests: string[] = []
beforeEach(() => {
    requests.length = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
        requests.push(String(input instanceof Request ? input.url : input))
        throw new Error('the demo asked the network')
    })
})
afterEach(() => vi.restoreAllMocks())

const open = async (params: Record<string, string>, node: () => React.ReactNode) => {
    search = new URLSearchParams(params)
    await render(node())
}

describe('the demo of the console', () => {
    it.each(DEMO_CONSOLE_PAGES)('opens %s without asking the network', async page => {
        await open({ page, id: '1' }, () => <DemoConsole fontCatalog={['Inter']} />)
        expect(text().length).toBeGreaterThan(40)
        expect(requests).toEqual([])
    })

    it('opens a client from the list and goes back to the tabs, on the console’s own links', async () => {
        await open({}, () => <DemoConsole fontCatalog={[]} />)
        expect(text()).toContain(ORGANIZATION.name)
        const client = document.querySelector<HTMLAnchorElement>('a[href="/organization/workspaces/2"]')
        expect(client).toBeTruthy()
        await act(async () => client!.click())
        expect(text()).toContain(WORKSPACES[1].name)
        const roles = document.querySelector<HTMLAnchorElement>('a[href="/organization/roles"]')
        await act(async () => roles!.click())
        expect(text()).toContain('Front desk')
        expect(requests).toEqual([])
    })
})

it('goes nowhere on a link that leaves the console', async () => {
    await open({}, () => <DemoConsole fontCatalog={[]} />)
    const away = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(link => !link.getAttribute('href')!.startsWith('/organization'))
    for (const link of away) {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true })
        await act(async () => void link.dispatchEvent(event))
        expect(event.defaultPrevented, link.href).toBe(true)
    }
    expect(text()).toContain(ORGANIZATION.name)
})

describe('the steps of the white label page', () => {
    it.each(DEMO_STEPS)('opens %s without asking the network', async step => {
        await open({ step }, () => <DemoSteps />)
        expect(text().length).toBeGreaterThan(40)
        expect(requests).toEqual([])
    })

    it('fills the new client by the form’s ids, whatever the language of its labels', async () => {
        await open({ step: 'new', play: 'still' }, () => <DemoSteps />)
        await act(() => new Promise(resolve => setTimeout(resolve, 600)))
        expect(document.querySelector<HTMLInputElement>('#new-client-name')?.value).toBe('Dental clinic')
        expect(document.querySelector<HTMLInputElement>('#new-client-email-1')?.value).toBe('lea@yourclient.com')
    })
})
