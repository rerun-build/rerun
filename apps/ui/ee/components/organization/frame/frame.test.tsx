// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, render } from '@/ee/test/console-dom'
import { inConsole } from '@/ee/test/console-screens'

import { ConsoleRail } from './ConsoleRail'
import { SuspendedBar } from './notices'
import { PhoneBar } from './PhoneMenu'
import { RAIL_GROUPS } from './rail-groups'
import { useWriteGuard, WriteGuardProvider } from './WriteGuard'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const run = vi.fn()
function Save({ min }: { min?: 'owner' }) {
    const { guard } = useWriteGuard(min)
    return <button onClick={guard(run)}>Save</button>
}
const guarded = (min?: 'owner') => (
    <WriteGuardProvider>
        <Save min={min} />
    </WriteGuardProvider>
)

describe('a change this person may not make', () => {
    it('runs when nothing holds it', async () => {
        run.mockReset()
        await inConsole(guarded('owner'))
        await click(button('Save'))
        expect(run).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['an Admin-only change pressed by a Member', { role: 'admin' as const }, 'Only an admin can do this'],
        ['anything while the organization is suspended', { suspended: true }, 'while Nordlys is suspended'],
    ])('says why instead: %s', async (_, options, reason) => {
        run.mockReset()
        await inConsole(guarded('owner'), options)
        expect(button('Save').disabled).toBe(false)
        await click(button('Save'))
        expect(run).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain(reason)
    })
})

describe('the suspension said on every page', () => {
    it('sends an Admin to Billing only when paying lifts it', async () => {
        await render(<SuspendedBar by="billing" role="owner" adminName={null} email={null} billingHref="/organization/billing" />)
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/organization/billing')
        await render(<SuspendedBar by="rerun" role="owner" adminName={null} email={null} billingHref="/organization/billing" />)
        expect(container.querySelector('a')).toBeNull()
    })

    it('names the Admin a Member has to ask', async () => {
        await render(<SuspendedBar by="billing" role="admin" adminName="Lea" email={null} />)
        expect(container.textContent).toContain('Ask Lea')
    })
})

describe('the menu of a phone', () => {
    it('leads to each section by a real link, and closes behind it', async () => {
        await render(<PhoneBar organization={{ name: 'Nordlys', iconUrl: null }} active="credit" hrefs={{ workspaces: '/organization/workspaces', credit: '/organization/credit' }} clients={3} outOfCredits={0} viewer={{ name: 'Me', email: null, photo: null }} />)
        await click(button('Open menu'))
        const links = [...document.querySelectorAll<HTMLAnchorElement>('[role="dialog"] a')]
        expect(links.map(link => link.getAttribute('href'))).toEqual(['/organization/workspaces', '/organization/credit'])
        expect(links[1]!.getAttribute('aria-current')).toBe('page')
        links[0]!.addEventListener('click', event => event.preventDefault())
        await click(links[0]!)
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
    })
})

it('has a place for the expert profile in the rail', () => {
    expect(RAIL_GROUPS.flatMap(group => group.entries.map(entry => entry.id))).toContain('expert')
})

describe('the rail', () => {
    const rail = (outOfCredits: number) => <ConsoleRail organization={{ name: 'Nordlys', iconUrl: null }} active="credit" hrefs={{ workspaces: '/organization/workspaces', credit: '/organization/credit' }} clients={3} outOfCredits={outOfCredits} viewer={{ name: 'Me', email: null, photo: null }} />

    it('shows only the sections that have a page, the open one marked', async () => {
        await render(rail(0))
        const links = [...container.querySelectorAll('nav a')]
        expect(links.map(link => link.textContent)).toEqual(['Workspaces', 'Credits'])
        expect(container.querySelector('nav [aria-current="page"]')?.textContent).toBe('Credits')
    })

    it('counts on Credits the clients stopped without any', async () => {
        await render(rail(2))
        expect(container.querySelector('nav [aria-current="page"]')?.textContent).toBe('Credits2')
    })
})
