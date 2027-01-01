// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const NORDLYS = { name: 'Nordlys', iconUrl: null }
const mocks = vi.hoisted(() => ({ inTeam: vi.fn(), user: { id: 'u1' } as { id: string } | null, workspace: null as { organization_id: string | null } | null }))
vi.mock('@/ee/actions/organization-entry.actions', () => ({ organizationEntryAction: mocks.inTeam }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: mocks.user, workspace: mocks.workspace }) }))
vi.mock('@/components/brand/BrandProvider', async () => {
    const { RERUN_BRAND } = await import('@rerun/contracts')
    return { useBrand: () => RERUN_BRAND }
})
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenuItem: ({ children }: { children: React.ReactNode }) => <div role="menuitem">{children}</div>,
    DropdownMenuIcon: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}))

let container: HTMLDivElement
let root: Root

// The first import transforms the whole graph, seconds on a loaded machine: paid here, not by a test.
beforeAll(async () => {
    await import('./OrganizationMenuItem')
}, 60_000)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.resetModules()
    localStorage.clear()
    mocks.inTeam.mockReset().mockResolvedValue(NORDLYS)
    mocks.user = { id: 'u1' }
    mocks.workspace = null
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

async function openMenu(offer = false) {
    const { OrganizationMenuItem } = await import('./OrganizationMenuItem')
    await act(async () => root.render(<OrganizationMenuItem key={Math.random()} offer={offer} />))
}

describe('OrganizationMenuItem', () => {
    it('leads someone of a team to their console, and asks once', async () => {
        await openMenu()
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/organization')
        expect(container.textContent).toContain('Nordlys console')
        mocks.workspace = { organization_id: 'o1' }
        await openMenu()
        expect(container.textContent).toContain('Back to Nordlys console')
        expect(mocks.inTeam).toHaveBeenCalledTimes(1)
    })

    it('is nothing to anyone else, nor when the server does not answer', async () => {
        mocks.inTeam.mockResolvedValue(null)
        await openMenu()
        expect(container.innerHTML).toBe('')
        mocks.user = { id: 'u2' }
        mocks.inTeam.mockRejectedValue(new Error('offline'))
        await openMenu()
        expect(container.innerHTML).toBe('')
    })

    it('never shows one account what another one is', async () => {
        await openMenu()
        mocks.user = { id: 'u2' }
        mocks.inTeam.mockReturnValue(new Promise(() => {}))
        await openMenu()
        expect(container.innerHTML).toBe('')
    })

    it('draws at once what this browser knows, and drops it once off the team', async () => {
        localStorage.setItem('rerun:organization-entry:u1', JSON.stringify(NORDLYS))
        mocks.inTeam.mockResolvedValue(null)
        await openMenu()
        expect(container.innerHTML).toBe('')
        expect(localStorage.getItem('rerun:organization-entry:u1')).toBeNull()
    })

    it('offers the white label to anyone else, in a workspace of their own', async () => {
        mocks.inTeam.mockResolvedValue(null)
        await openMenu(true)
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/organization/start')
        expect(container.textContent).toContain('White label')
    })

    it('holds the row with the offer while the server answers, then turns it into the console', async () => {
        let answer: (entry: typeof NORDLYS) => void = () => {}
        mocks.inTeam.mockReturnValue(new Promise<typeof NORDLYS>(resolve => (answer = resolve)))
        await openMenu(true)
        expect(container.textContent).toContain('White label')
        await act(async () => answer(NORDLYS))
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/organization')
    })

    it('never offers it inside a workspace an organization runs', async () => {
        mocks.inTeam.mockResolvedValue(null)
        await openMenu(false)
        expect(container.innerHTML).toBe('')
    })
})
