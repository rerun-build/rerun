// @vitest-environment happy-dom
import type { WorkspaceRegion } from '@rerun/cloud/engines'
import { DEFAULT_AI_DATA } from '@rerun/contracts'
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, submit, type } from '@/ee/test/console-dom'
import { actions } from '@/ee/test/console-mocks'
import { type Console, inConsole } from '@/ee/test/console-screens'

import { NewWorkspaceScreen } from './NewWorkspaceScreen'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('NewWorkspaceScreen', () => {
    const create = async (options?: Console, credits?: string) => {
        await inConsole(<NewWorkspaceScreen email="" templates={[]} regions={[]} aiData={DEFAULT_AI_DATA} />, options)
        await type('#new-workspace-name', 'Globex')
        await type('#new-workspace-email', 'Hank@Globex.test')
        if (credits) await click(button(credits))
        await submit()
    }
    const region = (id: string, available = true): WorkspaceRegion => ({ id, country: id.toUpperCase(), city: 'City', timeZone: 'UTC', continent: 'europe', available })
    const radio = (country: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(each => each.textContent?.includes(country))!

    it('creates the workspace in the region picked, the first free one picked first and a full one greyed out', async () => {
        actions.createOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspaceId: 9 })
        await inConsole(<NewWorkspaceScreen email="" templates={[]} regions={[region('de', false), region('fi'), region('ca')]} aiData={DEFAULT_AI_DATA} />)
        expect([radio('Germany').disabled, radio('Finland').getAttribute('aria-checked')]).toEqual([true, 'true'])
        await type('#new-workspace-name', 'Globex')
        await type('#new-workspace-email', 'Hank@Globex.test')
        await click(radio('Canada'))
        await submit()
        expect((actions.createOrganizationWorkspaceAction.mock.calls[0] as [FormData])[0].get('region')).toBe('ca')
    })

    it('creates a workspace with its credit, and reads the console again', async () => {
        actions.createOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspaceId: 9 })
        await create(undefined, '500')
        const [form, starting] = actions.createOrganizationWorkspaceAction.mock.calls[0] as [FormData, unknown]
        expect([form.get('name'), form.get('adminEmail'), form.get('locale'), form.get('logoFile'), form.get('region')]).toEqual(['Globex', 'hank@globex.test', 'en', null, null])
        expect(starting).toEqual({ credits: 500, requestId: expect.any(String) })
        expect(actions.loadOrganizationOverviewAction).toHaveBeenCalled()
        expect(container.querySelector('a[href="/organization/workspaces/9"]')).not.toBeNull()
    })

    it('keeps the form with the reason of a refusal', async () => {
        actions.createOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'organizationWorkspaceLimit', params: { max: 3 } })
        await create()
        expect(document.body.textContent).toContain('You reached your limit of 3 workspaces.')
        expect(document.querySelector<HTMLInputElement>('#new-workspace-name')!.value).toBe('Globex')
    })

    it('creates nothing under a suspended organization', async () => {
        await create({ suspended: true })
        expect(actions.createOrganizationWorkspaceAction).not.toHaveBeenCalled()
    })
})
