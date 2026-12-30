import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { assertAppActivated, assertMcpServerActivated, lockedSlugs, markLockedApps, withoutLockedApps } from './team-activation'
import type { ServiceSearchResult } from './types'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const REFUSED = { code: 'appNeedsTeamActivation' }

const app = (slug: string, team_activation: boolean, url = `https://mcp.${slug}.test/mcp`) => ({
    slug,
    name: slug,
    team_activation,
    manifest: { slug, name: slug, authMethods: [{ id: 'oauth', kind: 'oauth', mcpServers: [{ name: slug, transport: 'http', url, oauth: {} }] }] },
})

function database(activated: number[]) {
    withServiceRole(
        fakeSupabase(
            tableResolver({
                services: [app('ledger', true), app('notion', false)],
                service_activations: activated.map(workspace_id => ({ service_slug: 'ledger', workspace_id })),
            }),
        ),
    )
}

const result = (slug: string, installed = false) => ({ slug, name: slug, installed }) as ServiceSearchResult

beforeEach(() => database([7]))

describe('an app only the team turns on', () => {
    it('is locked everywhere but in the workspaces it was turned on for', async () => {
        expect([...(await lockedSlugs(7))]).toEqual([])
        expect([...(await lockedSlugs(8))]).toEqual(['ledger'])
        expect([...(await lockedSlugs(undefined))]).toEqual(['ledger'])
    })

    it('opens and closes at once as the team changes its mind', async () => {
        await expect(assertAppActivated(8, 'ledger')).rejects.toMatchObject({ ...REFUSED, params: { name: 'ledger' } })
        database([7, 8])
        await expect(assertAppActivated(8, 'ledger')).resolves.toBeUndefined()
        database([])
        await expect(assertAppActivated(7, 'ledger')).rejects.toMatchObject(REFUSED)
    })

    it('is refused for a further account too, and leaves every other app alone', async () => {
        await expect(assertAppActivated(8, 'ledger@k3x9ab')).rejects.toMatchObject(REFUSED)
        await expect(assertAppActivated(8, 'notion')).resolves.toBeUndefined()
    })

    it('is refused as a server added by hand at the same address', async () => {
        await expect(assertMcpServerActivated(8, 'https://mcp.ledger.test/mcp/')).rejects.toMatchObject(REFUSED)
        await expect(assertMcpServerActivated(7, 'https://mcp.ledger.test/mcp')).resolves.toBeUndefined()
        await expect(assertMcpServerActivated(8, 'https://mcp.notion.test/mcp')).resolves.toBeUndefined()
        await expect(assertMcpServerActivated(8, 'https://mcp.ledger.test/other')).resolves.toBeUndefined()
    })

    it('stays in the catalogue, marked with why, unless the coworker already uses it', async () => {
        const [locked, open] = await markLockedApps([result('ledger'), result('notion')], 8)
        expect(locked).toMatchObject({ needsTeamActivation: true, setupReason: expect.stringContaining('contact support') })
        expect(open).not.toHaveProperty('needsTeamActivation')
        expect((await markLockedApps([result('ledger', true)], 8))[0]).not.toHaveProperty('needsTeamActivation')
        expect((await markLockedApps([result('ledger')], 7))[0]).not.toHaveProperty('needsTeamActivation')
    })

    it('is never suggested', async () => {
        expect(await withoutLockedApps([{ slug: 'ledger' }, { slug: 'notion' }], 8)).toEqual([{ slug: 'notion' }])
    })

    it('fails closed when the apps cannot be read', async () => {
        withServiceRole(fakeSupabase(() => ({ error: { message: 'down' } })))
        await expect(assertAppActivated(7, 'notion')).rejects.toThrow('down')
    })

    // A self-hosted install fills its catalogue from the seed: no team is there to turn an app on.
    it('is unknown to the seed of a self-hosted install', () => {
        expect(readFileSync(fileURLToPath(new URL('../../../../supabase/seed.sql', import.meta.url)), 'utf8')).not.toContain('team_activation')
    })
})
