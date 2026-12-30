import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/lib/services/editions', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/services/editions')>()), workspaceEdition: vi.fn(async () => 'classic') }))

const closedCreditApps = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
vi.mock('@/lib/managed/billing', () => ({ closedCreditApps }))

const runs = vi.hoisted(() => ({ apps: ['slack', 'telegram'], database: null as unknown }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => runs.database }))
vi.mock('@rerun/cloud/apps', () => ({ isAppSlug: (value: string | null) => !!value && runs.apps.includes(value) }))

const keyApp = (slug: string, replaced_by: string | null = null) => ({ slug, enabled: true, replaced_by, manifest: { slug, name: slug, authMethods: [{ id: 'key', kind: 'key' }] } })
const coworkerApp = (slug: string, appSlug: string, enabled = true) => ({ slug, enabled, replaced_by: null, manifest: { slug, name: slug, authMethods: [{ id: 'app', kind: 'app', app: { appSlug } }] } })

async function catalogue(rows: object[]) {
    vi.resetModules()
    runs.database = fakeSupabase(tableResolver({ services: rows })).client
    return import('./service-editions.service')
}

const rows = [keyApp('notion'), keyApp('slack', 'slack-pro'), coworkerApp('slack-pro', 'slack')]

beforeEach(() => {
    runs.apps = ['slack', 'telegram']
})

describe('an app another one replaced', () => {
    it('leaves the catalogue, signed in or not, and its name leads to the new one', async () => {
        const editions = await catalogue(rows)
        expect(await editions.hiddenSlugsOf(7)).toEqual(['slack'])
        expect(await editions.hiddenSlugsOf(undefined)).toEqual(['slack'])
        expect((await editions.onlyServedInWorkspace(rows as { slug: string }[], undefined)).map(row => row.slug)).toEqual(['notion', 'slack-pro'])
        expect(await editions.currentServiceSlug('slack')).toBe('slack-pro')
        expect(await editions.currentServiceSlug('notion')).toBe('notion')
    })

    it('stays for a caller that asks for it by name, or cannot connect the new one', async () => {
        const editions = await catalogue([...rows, keyApp('telegram', 'telegram-pro'), coworkerApp('telegram-pro', 'telegram')])
        expect(await editions.hiddenSlugsOf(7, replacement => replacement === 'telegram-pro')).toEqual(['slack'])
        expect((await editions.onlyServedInWorkspace([{ slug: 'slack' }], 7, () => true)).map(row => row.slug)).toEqual(['slack'])
    })

    it('stays when the install cannot run the new one, which is hidden instead', async () => {
        runs.apps = []
        const editions = await catalogue(rows)
        expect(await editions.hiddenSlugsOf(undefined)).toEqual(['slack-pro'])
        expect(await editions.currentServiceSlug('slack')).toBe('slack')
    })

    it('stays while the new one is switched off', async () => {
        const editions = await catalogue([keyApp('slack', 'slack-pro'), coworkerApp('slack-pro', 'slack', false)])
        expect(await editions.currentServiceSlug('slack')).toBe('slack')
    })
})

describe('an app paid with a credit the organization closed', () => {
    it('is hidden in that workspace only', async () => {
        closedCreditApps.mockResolvedValueOnce(['x'])
        const editions = await catalogue([keyApp('notion'), keyApp('x')])
        expect(await editions.hiddenSlugsOf(7)).toEqual(['x'])
        expect(await editions.hiddenSlugsOf(7)).toEqual([])
        expect(await editions.hiddenSlugsOf(undefined)).toEqual([])
    })
})
