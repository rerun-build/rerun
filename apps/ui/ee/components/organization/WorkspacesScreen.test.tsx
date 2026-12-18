// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { stubClipboard } from '@/ee/test/clipboard'
import { button, click, container, submit, type } from '@/ee/test/console-dom'
import { actions, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, LEA, overview, workspace } from '@/ee/test/console-screens'

import { WorkspacesScreen } from './WorkspacesScreen'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('WorkspacesScreen', () => {
    const invited = workspace({ memberCount: 0, machine: 'none', pendingAdmin: { invitationId: LEA, email: 'lea@acme.test', expired: false } })

    it('sends an invitation again, and says to whom', async () => {
        await inConsole(<WorkspacesScreen setup={null} origin="https://app.test" />, { shown: overview([invited]) })
        await click(button('Resend invite'))
        expect(actions.resendOrganizationWorkspaceInvitationAction).toHaveBeenCalledExactlyOnceWith(7, LEA)
        expect(toast.success).toHaveBeenCalledWith('Invitation sent to lea@acme.test')
        expect(actions.loadOrganizationOverviewAction).toHaveBeenCalled()
    })

    it('gives credit to one that is out of it, then reads the console again', async () => {
        await inConsole(<WorkspacesScreen setup={null} origin="https://app.test" />, { shown: overview([workspace({ leftMicros: 0 })]) })
        await click(button('Add credit'))
        await type('#credit-amount', '20')
        actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...overview() })
        await submit()
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledExactlyOnceWith({ workspaceId: 7, credits: 20, requestId: expect.any(String) })
        expect(container.textContent).toContain('50 credits, Unused')
        expect(document.querySelector('form')).toBeNull()
    })

    const welcome = (options: Console = {}) => inConsole(<WorkspacesScreen setup={{ brand: true, domain: null, emailDomain: null, team: false }} origin="https://app.test" />, { shown: overview([]), ...options })

    it('walks an agency with no client through what is left to do', async () => {
        await welcome()
        expect(container.textContent).toContain('Nordlys is almost open.')
        expect([...container.querySelectorAll('ol a')].map(link => link.getAttribute('href'))).toEqual(['/organization/brand', '/organization/workspaces/new', '/organization/team'])
    })

    it('offers an owner the prompt for an agent, with a write key of a week', async () => {
        const copied = stubClipboard()
        actions.createOrganizationApiKeyAction.mockResolvedValue({ ok: true, key: 'rko_fresh', id: 'k1' })
        await welcome({ role: 'admin' })
        expect(button('Copy prompt').disabled).toBe(true)
        await welcome()
        await click(button('Copy prompt'))
        expect(actions.createOrganizationApiKeyAction).toHaveBeenCalledExactlyOnceWith({ name: 'Agent setup', access: 'write', expiresInDays: 7 })
        expect(copied[0]).toContain('https://app.test/api/mcp/organization')
    })
})
