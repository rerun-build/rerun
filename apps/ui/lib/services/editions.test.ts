import { beforeEach, describe, expect, it, vi } from 'vitest'

const brands = vi.hoisted(() => new Map<number, string | null>())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async (workspaceId: number) => ({ organizationId: brands.get(workspaceId) ?? null }) }))

import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { assertSignInOffered, manifestForEdition, servesEdition, workspaceEdition } from './editions'
import { serviceManifestSchema } from './manifest'

const hubServer = (slug: string) => ({ name: slug, transport: 'http', url: `\${RERUN_HUB_BASE_URL}/api/mcp/composio/${slug}` })

const github = serviceManifestSchema.parse({
    slug: 'github',
    name: 'GitHub',
    authMethods: [
        { id: 'oauth', kind: 'oauth', recommended: true, mcpServers: [{ name: 'github', transport: 'http', url: 'https://api.githubcopilot.com/mcp/', oauth: {} }] },
        { id: 'composio', kind: 'composio', composio: { toolkit: 'github', whiteLabelAuthConfigId: 'ac_neutral' }, mcpServers: [hubServer('github')] },
    ],
})
const gmail = serviceManifestSchema.parse({
    slug: 'gmail',
    name: 'Gmail',
    authMethods: [{ id: 'composio', kind: 'composio', recommended: true, composio: { toolkit: 'gmail', authConfigId: 'ac_rerun', whiteLabelAuthConfigId: 'ac_neutral' }, mcpServers: [hubServer('gmail')] }],
})
const typeform = serviceManifestSchema.parse({ slug: 'typeform', name: 'Typeform', authMethods: [{ id: 'managed', kind: 'managed', managed: { provider: 'typeform' } }] })
const notion = serviceManifestSchema.parse({ slug: 'notion', name: 'Notion', mcpServers: [{ name: 'notion', transport: 'http', url: 'https://mcp.notion.com/mcp', oauth: {} }] })
const brevo = serviceManifestSchema.parse({ slug: 'brevo', name: 'Brevo', inputs: [{ key: 'BREVO_API_KEY', label: 'API key', secret: true }] })

describe('editions of a connector', () => {
    beforeEach(() => {
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'Iv1.rerun')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'secret')
        vi.stubEnv('COMPOSIO_WHITE_LABEL_API_KEY', 'neutral-key')
        brands.clear()
        withServiceRole(fakeSupabase())
    })

    it('keeps an app signing in through Rerun to the classic cloud', () => {
        expect(servesEdition(typeform, 'classic')).toBe(true)
        expect(servesEdition(typeform, 'white_label')).toBe(false)
    })

    it('offers each edition the Composio project it has an auth config in', () => {
        expect(servesEdition(gmail, 'classic')).toBe(true)
        expect(servesEdition(gmail, 'white_label')).toBe(true)
        expect(manifestForEdition(github, 'classic')?.authMethods.map(method => method.id)).not.toContain('composio')
    })

    it('gives a white label workspace the Composio way to connect an app Rerun signs in to', () => {
        expect(manifestForEdition(github, 'classic')?.authMethods.map(method => method.id)).toEqual(['oauth'])
        const neutral = manifestForEdition(github, 'white_label')
        expect(neutral?.authMethods.map(method => method.id)).toEqual(['composio'])
        expect(neutral?.authMethods[0].recommended).toBe(true)
    })

    it('keeps the Composio apps of a white label workspace on Rerun’s project until the unbranded one has its key', () => {
        vi.stubEnv('COMPOSIO_WHITE_LABEL_API_KEY', '')
        expect(manifestForEdition(gmail, 'white_label')).toBe(gmail)
        expect(manifestForEdition(github, 'white_label')).toBeNull()
    })

    it('leaves out an app with no way to connect without Rerun', () => {
        expect(manifestForEdition(typeform, 'white_label')).toBeNull()
    })

    it('serves both editions an app that signs in on its own or takes a key', () => {
        expect(servesEdition(notion, 'white_label')).toBe(true)
        expect(servesEdition(brevo, 'white_label')).toBe(true)
        expect(manifestForEdition(brevo, 'white_label')).toBe(brevo)
    })

    it('keeps a self-hosted blank auth config listed, to be filled in', () => {
        const blank = serviceManifestSchema.parse({ ...gmail, authMethods: [{ ...gmail.authMethods[0], composio: { toolkit: 'gmail', authConfigId: '' } }] })
        expect(servesEdition(blank, 'classic')).toBe(true)
    })

    it('refuses a Composio method with no auth config at all', () => {
        expect(() => serviceManifestSchema.parse({ ...gmail, authMethods: [{ ...gmail.authMethods[0], composio: { toolkit: 'gmail' } }] })).toThrow()
    })

    it('reads the edition off the workspace brand', async () => {
        brands.set(7, 'org-1')
        expect(await workspaceEdition(7)).toBe('white_label')
        expect(await workspaceEdition(8)).toBe('classic')
    })

    it('refuses a consent in Rerun’s name in a white label workspace only', async () => {
        brands.set(7, 'org-1')
        await expect(assertSignInOffered(7, { managed: true, provider: 'Typeform', app: 'typeform' })).rejects.toMatchObject({ code: 'signInNotOffered' })
        await expect(assertSignInOffered(7, { mcpUrl: 'https://api.githubcopilot.com/mcp/', ownClient: false })).rejects.toMatchObject({ code: 'signInNotOffered' })
        await expect(assertSignInOffered(7, { mcpUrl: 'https://mcp.notion.com/mcp', ownClient: false })).resolves.toBeUndefined()
        await expect(assertSignInOffered(8, { managed: true, provider: 'Typeform', app: 'typeform' })).resolves.toBeUndefined()
    })

    it('refuses every way to sign in to an app only the team turns on, until it did', async () => {
        const apps = [typeform, gmail, notion].map(manifest => ({ slug: manifest.slug, name: manifest.name, team_activation: true, manifest }))
        withServiceRole(fakeSupabase(tableResolver({ services: apps, service_activations: apps.map(app => ({ service_slug: app.slug, workspace_id: 9 })) })))
        const signIns = [
            { managed: true, provider: 'Typeform', app: 'typeform' },
            { composio: true, app: 'gmail@k3x9ab' },
            { mcpUrl: 'https://mcp.notion.com/mcp', ownClient: false },
        ] as const
        for (const signIn of signIns) {
            await expect(assertSignInOffered(8, signIn)).rejects.toMatchObject({ code: 'appNeedsTeamActivation' })
            await expect(assertSignInOffered(9, signIn)).resolves.toBeUndefined()
        }
    })

    it('leaves a server signed in to with the person’s own OAuth app, which bills them', async () => {
        withServiceRole(fakeSupabase(tableResolver({ services: [{ slug: 'notion', name: 'Notion', team_activation: true, manifest: notion }] })))
        await expect(assertSignInOffered(8, { mcpUrl: 'https://mcp.notion.com/mcp', ownClient: true })).resolves.toBeUndefined()
    })
})
