// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import type { OrganizationWebhook } from '@/ee/services/organization-webhooks.service'
import { stubClipboard } from '@/ee/test/clipboard'
import { button, buttons, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { actions, hubReads, toast, webhookActions } from '@/ee/test/console-mocks'
import { type Console, inConsole } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { ApiScreen } from './ApiScreen'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-webhooks.actions', async () => (await import('@/ee/test/console-mocks')).webhookActions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('@/lib/reads/read-from-hub', async () => (await import('@/ee/test/console-mocks')).hubReads)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const apiKey = (overrides: Partial<OrganizationApiKeyEntry> = {}): OrganizationApiKeyEntry => ({ id: 'k1', name: 'CI', prefix: 'rko_abc', access: 'read', origin: 'console', clientName: null, createdBy: null, createdAt: '2026-12-01T00:00:00.000Z', expiresAt: null, lastUsedAt: null, ...overrides })
const webhook: OrganizationWebhook = { id: 'w1', name: 'Backend', url: 'https://nordlys.test/hook', events: ['workspace.ready'], enabled: true, createdAt: '2026-12-01T00:00:00.000Z' }

const listed = (keys: OrganizationApiKeyEntry[], webhooks: OrganizationWebhook[] = []) => hubReads.readFromHub.mockImplementation(async (name: string) => (name === 'organizationApiKeys' ? keys : webhooks))

describe('ApiScreen', () => {
    afterEach(() => vi.unstubAllGlobals())

    const render = ({ keys = [], webhooks = [], ...options }: Console & { keys?: OrganizationApiKeyEntry[]; webhooks?: OrganizationWebhook[] } = {}) => {
        listed(keys, webhooks)
        return inConsole(
            <WriteGuardProvider>
                <ApiScreen initialKeys={{ keys }} initialWebhooks={{ webhooks }} maxKeys={20} origin="https://app.test" />
            </WriteGuardProvider>,
            options,
        )
    }

    it('says where each key comes from', async () => {
        await render({ keys: [apiKey({ id: 'a', name: 'My assistant', origin: 'mcp', clientName: 'Claude Desktop' }), apiKey({ id: 'b', name: 'Agent setup', origin: 'agent_setup' }), apiKey(), apiKey({ id: 'd', name: 'Old one', origin: null })] })
        expect(container.textContent).toContain('1 app connected · 4 keys')
        expect(container.textContent).toContain('Connected from Claude')
        expect(container.textContent).toContain('From the setup prompt')
        expect(container.textContent?.match(/Created in the console/g)).toHaveLength(1)
        expect(container.textContent).toContain('4 of 20')
    })

    it('fills the first request with the key it creates', async () => {
        actions.createOrganizationApiKeyAction.mockResolvedValue({ ok: true, key: 'rko_fresh', id: 'k' })
        await render()
        await click(button('Your code'))
        await vi.waitFor(() => expect(container.textContent).toContain('Bearer rko_...'))
        await click(button('Create a key'))
        expect(actions.createOrganizationApiKeyAction).toHaveBeenCalledExactlyOnceWith({ name: 'Your code', access: 'write', expiresInDays: null }, 'console')
        expect(container.textContent).toContain('Bearer rko_fresh')
        await vi.waitFor(() => expect(container.textContent).toContain('the key is not shown again'))
    })

    it('takes a key out of the first request once it is revoked', async () => {
        actions.createOrganizationApiKeyAction.mockImplementation(async () => {
            listed([apiKey({ id: 'k' })])
            return { ok: true, key: 'rko_fresh', id: 'k' }
        })
        actions.revokeOrganizationApiKeyAction.mockImplementation(async () => {
            listed([])
            return { ok: true }
        })
        await render()
        await click(button('Your code'))
        await click(await vi.waitFor(() => button('Create a key')))
        expect(container.textContent).toContain('Bearer rko_fresh')
        await click(button('Revoke CI'))
        await click(lastButton('Revoke'))
        await vi.waitFor(() => expect(container.textContent).not.toContain('rko_fresh'))
        expect(container.textContent).toContain('Bearer rko_...')
    })

    it('copies the setup prompt with a key of its own', async () => {
        const copied = stubClipboard()
        actions.createOrganizationApiKeyAction.mockResolvedValue({ ok: true, key: 'rko_fresh', id: 'k' })
        await render()
        await click(button('Copy the prompt'))
        expect(actions.createOrganizationApiKeyAction).toHaveBeenCalledExactlyOnceWith({ name: 'Agent setup', access: 'write', expiresInDays: 7 }, 'agent_setup')
        expect(copied[0]).toContain('Bearer rko_fresh')
    })

    it('gives OpenClaw and Hermes their commands', async () => {
        await render()
        await click(button('OpenClaw'))
        await vi.waitFor(() => expect(container.textContent).toContain('openclaw mcp login nordlys'))
        await click(button('Hermes'))
        await vi.waitFor(() => expect(container.textContent).toContain('hermes mcp add nordlys --url https://app.test/'))
    })

    it('lets an Admin of a suspended organization revoke a key, and create none', async () => {
        await render({ keys: [apiKey()], suspended: true })
        await click(button('Create key'))
        expect(document.querySelector('[role="dialog"] form')).toBeNull()
        await click(button('Revoke CI'))
        await click(lastButton('Revoke'))
        expect(actions.revokeOrganizationApiKeyAction).toHaveBeenCalledExactlyOnceWith('k1')
        expect(toast.success).toHaveBeenCalledWith('CI revoked.')
    })

    it('shows the secret of a new webhook once', async () => {
        webhookActions.createOrganizationWebhookAction.mockResolvedValue({ ok: true, secret: 'whsec_once' })
        await render()
        await click(button('New webhook'))
        const [name, url] = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] form input:not([aria-label])')]
        await type(`[id="${name.id}"]`, 'Backend')
        await type(`[id="${url.id}"]`, 'https://nordlys.test/hook')
        await submit()
        expect(webhookActions.createOrganizationWebhookAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Backend', url: 'https://nordlys.test/hook', events: expect.arrayContaining(['workspace.ready', 'run.failed']) }))
        expect(document.body.textContent).toContain('whsec_once')
        await click(button('Done'))
        await vi.waitFor(() => expect(document.body.textContent).not.toContain('whsec_once'))
    })

    it('deletes a webhook once confirmed', async () => {
        await render({ webhooks: [webhook] })
        await click(button('Delete Backend'))
        expect(webhookActions.deleteOrganizationWebhookAction).not.toHaveBeenCalled()
        await click(lastButton('Delete'))
        expect(webhookActions.deleteOrganizationWebhookAction).toHaveBeenCalledExactlyOnceWith('w1')
    })

    it('leaves the page readable to a Member, and says who changes it', async () => {
        await render({ role: 'admin', keys: [apiKey()], webhooks: [webhook] })
        expect(container.textContent).toContain('Only admins can connect an AI app or create a key.')
        for (const name of ['Create key', 'Revoke CI', 'New webhook', 'Delete Backend']) {
            expect(button(name).disabled, name).toBe(false)
            await click(button(name))
        }
        expect(document.body.textContent).toContain('Only an admin can do this')
        expect(buttons().some(each => each.textContent === 'Revoke' && !each.getAttribute('aria-label'))).toBe(false)
        expect(actions.revokeOrganizationApiKeyAction).not.toHaveBeenCalled()
    })
})
