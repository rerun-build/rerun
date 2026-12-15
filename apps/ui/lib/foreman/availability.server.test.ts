import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, RERUN_BRAND } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const workspaceBrand = vi.hoisted(() => vi.fn())
const workspaceFeaturesOf = vi.hoisted(() => vi.fn())
vi.mock('server-only', () => ({}))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand }))
vi.mock('@/lib/workspace/features.server', () => ({ workspaceFeaturesOf }))

const { assertChiefOfStaff, workspaceHasChiefOfStaff } = await import('./availability.server')

const NORDLYS = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' }

describe('workspaceHasChiefOfStaff', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        workspaceFeaturesOf.mockResolvedValue(DEFAULT_WORKSPACE_SETTINGS.features)
    })

    it('gives every workspace of Rerun its Chief of Staff, without reading what an organization set', async () => {
        workspaceBrand.mockResolvedValue(RERUN_BRAND)
        expect(await workspaceHasChiefOfStaff(7)).toBe(true)
        expect(workspaceFeaturesOf).not.toHaveBeenCalled()
    })

    it("refuses an organization's workspace until the organization gives it one", async () => {
        workspaceBrand.mockResolvedValue(NORDLYS)
        expect(await workspaceHasChiefOfStaff(7)).toBe(false)
        await expect(assertChiefOfStaff(7)).rejects.toThrow()
        workspaceFeaturesOf.mockResolvedValue({ ...FULL_ACCESS, chiefOfStaff: true })
        expect(await workspaceHasChiefOfStaff(7)).toBe(true)
        await expect(assertChiefOfStaff(7)).resolves.toBeUndefined()
        expect(workspaceFeaturesOf).toHaveBeenCalledWith(7)
    })
})
