// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { catalog, entry, paidApps, resetCatalog, useRegistry } from './services.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { compileService } from '@/lib/services/compiler'
import { syncAppConnector } from '@rerun/cloud/apps.server'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { getServiceDetails, installService, listInstalledServices, searchServices } from './services.service'

// The paid apps (WhatsApp Pro, LinkedIn Pro) in the catalog a coworker reads and installs from: which plans
// are sold them, what a client workspace was given, the Chief of Staff, and accounts signed out.

beforeEach(resetCatalog)

describe('searchServices', () => {
    it.each(['base', 'lifetime'])('lists the paid apps for a workspace on the %s plan', async plan => {
        useRegistry({ services: {} })
        paidApps.plan = plan
        const { results } = await searchServices('agent')

        expect(results.map(r => r.slug)).toContain('whatsapp-pro')
    })

    it('leaves the paid apps out for an AppSumo workspace, which is not sold them', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'lifetime_restricted'
        const { results } = await searchServices('agent')

        expect(results.map(r => r.slug)).toEqual(['gmail', 'notion'])
    })
})

describe('a paid app whose accounts are signed out', () => {
    const whatsapp = { appSlug: 'whatsapp', serverName: 'whatsapp_pro', accountLabel: 'Jake Dorow' }
    const account = (id: string, status: string) => ({ id, workspace_id: 7, label: id, status })
    const bound = (connection_id: string) => ({ agent_id: 'agent', app_slug: 'whatsapp', connection_id, created_at: connection_id })

    function holding(connections: object[]) {
        const accounts = tableResolver({ agents: [{ id: 'agent', workspace_id: 7 }], app_connections: connections, app_connection_agents: connections.map(c => bound((c as { id: string }).id)) })
        const supabase = fakeSupabase((table, calls) => (table === 'services' ? catalog(table, calls) : accounts(table, calls)))
        withServiceRole(supabase)
        return supabase
    }

    const statusOf = async (key: string) => (await listInstalledServices('agent')).services.find(service => service.key === key)?.status

    beforeEach(() => useRegistry({ services: { 'whatsapp-pro': entry({ app: whatsapp }), gmail: entry() } }))

    it('says sign in when every account the coworker holds is signed out', async () => {
        holding([account('jake', 'needs_reconnect')])
        expect(await statusOf('whatsapp-pro')).toBe('needs_auth')
    })

    it('stays active while one account still works, or one is only paused', async () => {
        holding([account('jake', 'needs_reconnect'), account('ada', 'connected')])
        expect(await statusOf('whatsapp-pro')).toBe('active')
        holding([account('bea', 'paused')])
        expect(await statusOf('whatsapp-pro')).toBe('active')
    })

    it('says sign in in the details the coworker and the chat card read', async () => {
        holding([account('jake', 'needs_reconnect')])
        expect(await getServiceDetails('agent', 'whatsapp-pro')).toMatchObject({ installStatus: 'needs_auth', installed: false })
        holding([account('jake', 'needs_reconnect'), account('ada', 'connected')])
        expect(await getServiceDetails('agent', 'whatsapp-pro')).toMatchObject({ installStatus: 'active', installed: true })
    })

    it('says sign in in the search the coworker reads', async () => {
        holding([account('jake', 'connecting')])
        const { results } = await searchServices('agent')
        expect(results.find(result => result.slug === 'whatsapp-pro')).toMatchObject({ installStatus: 'needs_auth', installed: false })
        expect(results.find(result => result.slug === 'gmail')).toMatchObject({ installStatus: 'active' })
    })

    it('reads no account for an app that is not a paid one', async () => {
        useRegistry({ services: { gmail: entry() } })
        const supabase = holding([account('jake', 'needs_reconnect')])
        expect(await statusOf('gmail')).toBe('active')
        expect(supabase.chainsOn('app_connection_agents')).toHaveLength(0)
    })
})

describe('the paid apps of a client workspace', () => {
    it('lists only the apps its organization gave it accounts of', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'organization'
        expect((await searchServices('agent')).results.map(r => r.slug)).toEqual(['gmail', 'notion'])

        paidApps.given = ['whatsapp']
        expect((await searchServices('agent')).results.map(r => r.slug)).toEqual(['gmail', 'notion', 'whatsapp-pro'])
    })

    it('installs one only once it was given an account of it', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'organization'
        await expect(installService('agent', 'whatsapp-pro')).rejects.toThrow('WhatsApp Pro is not available in this workspace.')

        paidApps.given = ['whatsapp']
        await expect(installService('agent', 'whatsapp-pro')).resolves.toMatchObject({ slug: 'whatsapp-pro' })
    })
})

describe('installService on a lifetime workspace', () => {
    it('refuses a paid app on the AppSumo plan', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'lifetime_restricted'

        await expect(installService('agent', 'whatsapp-pro')).rejects.toThrow('WhatsApp Pro is not included in the lifetime plan.')
        expect(compileService).not.toHaveBeenCalled()
    })

    it('installs a paid app on the full lifetime plan, which buys its slots', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'lifetime'

        await expect(installService('agent', 'whatsapp-pro')).resolves.toMatchObject({ slug: 'whatsapp-pro' })
    })

    it('still installs any other service', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'lifetime_restricted'

        await expect(installService('agent', 'gmail')).resolves.toMatchObject({ slug: 'gmail' })
    })
})

// The account a paid app acts with is bound to a coworker's row, which the Chief of Staff does not have.
describe('the paid apps and the Chief of Staff', () => {
    const ACTOR = { kind: 'workspace', workspaceId: 7 } as const

    it('lists them in its catalog on a plan that sells them', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'base'
        const { results } = await searchServices('foreman', undefined, undefined, ACTOR)

        expect(results.map(r => r.slug)).toEqual(['gmail', 'notion', 'whatsapp-pro'])
    })

    it('leaves them out on a plan that does not', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'lifetime_restricted'
        const { results } = await searchServices('foreman', undefined, undefined, ACTOR)

        expect(results.map(r => r.slug)).toEqual(['gmail', 'notion'])
    })

    it('installs one on it, bound to its row', async () => {
        useRegistry({ services: {} })
        paidApps.plan = 'base'
        vi.mocked(compileService).mockResolvedValueOnce({ toolNames: [], oauth: null, managed: null, composio: null, app: { appSlug: 'whatsapp', serverName: 'whatsapp_pro' } } as never)

        await expect(installService('foreman', 'whatsapp-pro', {}, undefined, ACTOR)).resolves.toMatchObject({ status: 'needs_auth', slug: 'whatsapp-pro' })
        expect(vi.mocked(syncAppConnector).mock.calls.at(-1)?.slice(1)).toEqual(['foreman-row', 'whatsapp'])
    })
})
