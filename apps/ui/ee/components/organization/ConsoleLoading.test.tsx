// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { container, render } from '@/ee/test/console-dom'
import { place } from '@/ee/test/console-mocks'
import '@/ee/test/console-screens'

import { ConsoleLoading } from './ConsoleFrame'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('ConsoleLoading', () => {
    const load = (pathname: string) => {
        place.pathname = pathname
        return render(<ConsoleLoading organization={{ name: 'Nordlys', iconUrl: null }} hosted />)
    }

    it.each([
        ['/organization/workspaces', 'h1', 'Workspaces'],
        ['/organization/credit', 'h1', 'Credits'],
        ['/organization/brand', 'h1', 'Brand'],
        ['/organization/domains', 'h1', 'Domains'],
        ['/organization/workspaces/7', 'main', 'People'],
    ])('draws the page of %s beside the rail', async (pathname, selector, text) => {
        await load(pathname)
        expect(container.querySelector('nav')).not.toBeNull()
        expect(container.querySelector(selector)!.textContent).toContain(text)
        expect(container.querySelector('main [data-slot="skeleton"]')).not.toBeNull()
    })

    it.each(['/organization/team', '/organization/api', '/organization/getting-started'])('draws a page still to come for %s', async pathname => {
        await load(pathname)
        expect(container.querySelector('nav')).not.toBeNull()
        expect(container.querySelector('main [aria-busy] [data-slot="skeleton"]')).not.toBeNull()
    })

    it('keeps the rail beside the steps of a new client', async () => {
        await load('/organization/workspaces/new')
        expect(container.querySelector('nav')).not.toBeNull()
        expect(container.querySelector('h1')!.textContent).toBe('Who is this workspace for?')
    })
})
