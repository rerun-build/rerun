// @vitest-environment happy-dom
import { FULL_ACCESS, type OrganizationRoleTemplate } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClientPerson, ConsoleRoles } from '@/ee/services/organization-people.service'
import { button, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { roleActions, router, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, pick, REFUSED } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { RoleScreen } from './RoleScreen'
import { ROLE_STARTS } from './roles'
import { RolesScreen } from './RolesScreen'

vi.mock('@/ee/actions/organization-roles.actions', async () => (await import('@/ee/test/console-mocks')).roleActions)
vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const ALL = { kind: 'all' } as const
const FRONT_DESK: OrganizationRoleTemplate = { id: 'front', name: 'Front desk', permissions: ROLE_STARTS.frontDesk, reach: ALL, memberCount: 1, createdAt: '2026-11-01T00:00:00Z' }
const person = (id: string, name: string, workspaceId: number, overrides: Partial<ClientPerson> = {}): ClientPerson => ({ id, workspaceId, name, email: `${id}@client.test`, photo: null, role: { ref: 'member', kind: 'default', name: null }, lastAdmin: false, invited: false, ...overrides })
const LEA = person('lea', 'Lea', 7, { role: { ref: 'admin', kind: 'admin', name: null }, lastAdmin: true })
const JO = person('jo', 'Jo', 7, { role: { ref: 'front', kind: 'organization', name: 'Front desk' } })
const SAM = person('sam', 'Sam', 8)
const DATA: ConsoleRoles = { roles: [FRONT_DESK], people: [LEA, JO, SAM], clients: [{ id: 7, name: 'Acme', iconUrl: null }, { id: 8, name: 'Globex', iconUrl: null }], features: FULL_ACCESS }

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const option = (name: string) => all('[role="option"]').find(candidate => candidate.textContent?.includes(name))!
const level = (group: string, name: string) => all(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`).find(radio => radio.textContent?.trim() === name)!

beforeEach(() => {
    roleActions.listOrganizationRolesAction.mockResolvedValue({ ok: true, ...DATA })
})

const shown = (node: React.ReactNode, options?: Console) => inConsole(<WriteGuardProvider>{node}</WriteGuardProvider>, options)

describe('RolesScreen', () => {
    const show = (data = DATA, options?: Console) => shown(<RolesScreen initial={data} />, options)

    it('leads to the page of each role, the built-in ones included', async () => {
        await show()
        const front = container.querySelector('a[href="/organization/roles/front"]')
        expect(front?.textContent).toBe('Front desk')
        expect(container.querySelector('a[href="/organization/roles/admin"]')?.textContent).toBe('Admin')
        expect(container.textContent).toContain('1 person')
    })

    it('starts a first role from the one picked, in every client, and opens it', async () => {
        roleActions.createOrganizationRoleAction.mockResolvedValue({ ok: true, roleId: 'new' })
        await show({ ...DATA, roles: [] })
        await click(all('[role="radio"]').find(radio => radio.textContent?.startsWith('Reviewer'))!)
        await click(button('Create role'))
        await submit()
        expect(roleActions.createOrganizationRoleAction).toHaveBeenCalledExactlyOnceWith({ name: 'Reviewer', permissions: ROLE_STARTS.reviewer, reach: ALL })
        expect(router.push).toHaveBeenCalledWith('/organization/roles/new')
    })

    it('stays on the list when a role is refused', async () => {
        roleActions.createOrganizationRoleAction.mockResolvedValue(REFUSED)
        await show()
        await click(button('New role'))
        await type('input[name="name"]', 'Night shift')
        await submit()
        expect(toast.error).toHaveBeenCalled()
        expect(router.push).not.toHaveBeenCalled()
    })
})

describe('RoleScreen', () => {
    const show = (roleId = 'front', data = DATA, options?: Console) => {
        roleActions.listOrganizationRolesAction.mockResolvedValue({ ok: true, ...data })
        return shown(<RoleScreen roleId={roleId} initial={data} />, options)
    }

    it('saves a level as it is picked', async () => {
        await show()
        await click(level('Brain', 'None'))
        const [id, input] = roleActions.updateOrganizationRoleAction.mock.calls[0]
        expect(id).toBe('front')
        expect(input).toMatchObject({ name: 'Front desk', reach: ALL })
        expect(input.permissions.length).toBeLessThan(ROLE_STARTS.frontDesk.length)
    })

    it('puts a refused level back', async () => {
        roleActions.updateOrganizationRoleAction.mockResolvedValue(REFUSED)
        await show()
        await click(level('Brain', 'None'))
        await vi.waitFor(() => expect(level('Brain', 'Read').getAttribute('aria-checked')).toBe('true'))
        expect(toast.error).toHaveBeenCalled()
    })

    it('says a role kept to a few clients will reach them all', async () => {
        const limited: OrganizationRoleTemplate = { ...FRONT_DESK, reach: { kind: 'chosen', workspaceIds: [7] } }
        await show('front', { ...DATA, roles: [limited] })
        expect(container.textContent).toContain('In 1 client for now.')
        await show()
        expect(container.textContent).not.toContain('for now.')
    })

    it('gives the role to someone found by their client, never to a last Admin', async () => {
        await show()
        await click(button('Add a person'))
        expect(option('Lea').getAttribute('aria-disabled')).toBe('true')
        expect(option('Jo').getAttribute('aria-disabled')).toBe('true')
        await click(option('Sam'))
        expect(roleActions.giveOrganizationRoleAction).toHaveBeenCalledExactlyOnceWith(8, 'sam', 'front')
        expect(toast.success).toHaveBeenCalledWith('Front desk given to Sam.')
    })

    it('takes the role back from someone, who becomes a Member', async () => {
        await show()
        await click(button('Make Jo a Member'))
        expect(roleActions.resetOrganizationPersonRoleAction).toHaveBeenCalledExactlyOnceWith(7, 'jo')
        expect(toast.success).toHaveBeenCalledWith('Jo is now a Member.')
    })

    it('deletes once confirmed, says who became a Member, and goes back to the list', async () => {
        await show()
        await pick('Delete', 'Actions for Front desk')
        expect(roleActions.deleteOrganizationRoleAction).not.toHaveBeenCalled()
        roleActions.listOrganizationRolesAction.mockResolvedValue({ ok: true, ...DATA, roles: [], people: [LEA, SAM] })
        await click(lastButton('Delete'))
        expect(roleActions.deleteOrganizationRoleAction).toHaveBeenCalledExactlyOnceWith('front')
        expect(toast.success).toHaveBeenCalledWith('Front desk deleted. 1 person is now a Member.')
        expect(router.push).toHaveBeenCalledWith('/organization/roles')
    })

    it('duplicates under a free name', async () => {
        roleActions.createOrganizationRoleAction.mockResolvedValue({ ok: true, roleId: 'copy' })
        await show()
        await pick('Duplicate', 'Actions for Front desk')
        await submit()
        expect(roleActions.createOrganizationRoleAction).toHaveBeenCalledExactlyOnceWith({ name: 'Front desk copy', permissions: FRONT_DESK.permissions, reach: ALL })
    })

    it('only shows a built-in role: its levels, and who has it', async () => {
        await show('admin')
        expect(container.querySelector('h1')?.textContent).toContain('Admin')
        expect(container.textContent).toContain('Last Admin')
        expect(all('[role="radiogroup"]')).toHaveLength(0)
        expect(container.textContent).not.toContain('Add a person')
    })

    it('changes nothing while the organization is suspended, and says why', async () => {
        await show('front', DATA, { suspended: true })
        await click(level('Brain', 'None'))
        expect(document.body.textContent).toContain('suspended')
        await click(button('Got it'))
        await pick('Duplicate', 'Actions for Front desk')
        await vi.waitFor(() => expect(document.body.textContent).toContain('suspended'))
        expect(roleActions.updateOrganizationRoleAction).not.toHaveBeenCalled()
    })
})
