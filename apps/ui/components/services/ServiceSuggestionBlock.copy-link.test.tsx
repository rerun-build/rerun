import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { AuthMethodSummary } from '@/lib/services/types'
import type { ResolvedService } from './ServiceSuggestionBlock'

const shell = vi.hoisted(() => ({ desktop: true }))
vi.mock('@/app/api/_actions/services.actions', () => ({}))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/components/services/service-setup-driver', () => ({ useServiceSetupDriver: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/components/services/connect-link/connect-link', async original => ({ ...(await original<object>()), useSignInLinkOffered: () => shell.desktop }))

const { ServiceSuggestionCard } = await import('./ServiceSuggestionBlock')

const OAUTH: AuthMethodSummary = { id: 'oauth', label: '', kind: 'oauth', recommended: true, inputs: [], requiresSecrets: false }
const KEY: AuthMethodSummary = { id: 'key', label: '', kind: 'key', recommended: true, inputs: [{ key: 'API_KEY', label: 'Key', type: 'password', required: true, secret: true }], requiresSecrets: true }

function markup(authMethods: AuthMethodSummary[]) {
    const service: ResolvedService = { slug: 'gmail', name: 'Gmail', category: 'communication', icon: null, authMethods, installStatus: null, notFound: false, alternatives: [], vaultAccounts: [], canAttachVault: true, multiInstance: false }
    return renderToStaticMarkup(createElement(ServiceSuggestionCard, { agentId: 'argus', services: [service], onDone: () => {} }))
}

describe('ServiceSuggestionCard, the sign-in link (RER-1936)', () => {
    it('sits next to Connect in the desktop app when one click signs in', () => {
        expect(markup([OAUTH])).toContain('More ways to connect')
    })

    it('stays out of the card for an app that takes a key, and on the web', () => {
        expect(markup([KEY])).not.toContain('More ways to connect')
        shell.desktop = false
        expect(markup([OAUTH])).not.toContain('More ways to connect')
        shell.desktop = true
    })
})
