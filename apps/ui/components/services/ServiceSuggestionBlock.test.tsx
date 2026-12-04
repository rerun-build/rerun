import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ResolvedService } from './ServiceSuggestionBlock'

vi.mock('@/app/api/_actions/services.actions', () => ({}))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/components/services/service-setup-driver', () => ({ useServiceSetupDriver: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { ServiceSuggestionCard } = await import('./ServiceSuggestionBlock')

function cloudflare(installStatus: ResolvedService['installStatus'], vaultLabels: string[]): ResolvedService {
    return {
        slug: 'cloudflare',
        reason: 'Read the DNS of both accounts',
        name: 'Cloudflare',
        category: 'dev',
        icon: null,
        authMethods: [{ id: 'default', label: '', kind: 'oauth', recommended: true, inputs: [], requiresSecrets: false }],
        installStatus,
        notFound: false,
        alternatives: [],
        vaultAccounts: vaultLabels.map((label, i) => ({ id: `item-${i}`, slug: 'cloudflare', label })),
        canAttachVault: true,
    }
}

function cardText(service: ResolvedService): string {
    const markup = renderToStaticMarkup(createElement(ServiceSuggestionCard, { agentId: 'argus', services: [service], onDone: () => {} }))
    return markup
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

describe('ServiceSuggestionCard', () => {
    it('offers the Vault accounts the coworker lacks when it already holds one account of the app', () => {
        const text = cardText(cloudflare('active', ['Personal']))

        expect(text).toContain('Cloudflare connected')
        expect(text).toContain('Already in the Vault')
        expect(text).toContain('Use Personal')
    })

    it('shows only the connected line when the Vault holds no other account of the app', () => {
        const text = cardText(cloudflare('active', []))

        expect(text).toContain('Cloudflare connected')
        expect(text).toContain('Reconnect')
        expect(text).not.toContain('Already in the Vault')
    })

    it('offers the Vault accounts next to New account when the coworker has none of the app', () => {
        const text = cardText(cloudflare(null, ['Work', 'Personal']))

        expect(text).toContain('New account')
        expect(text).toContain('Use Work')
        expect(text).toContain('Use Personal')
        expect(text).not.toContain('Cloudflare connected')
    })

    it('offers the site on the coworker computer under the app when the coworker named one', () => {
        const paidApp = [{ id: 'app', label: 'Account', kind: 'app' as const, recommended: true, inputs: [], requiresSecrets: false }]
        const whatsapp = { ...cloudflare(null, []), slug: 'whatsapp-pro', name: 'WhatsApp Pro', authMethods: paidApp, computer: { site: 'WhatsApp Web' } }

        expect(cardText(whatsapp)).toContain('Or for free')
        expect(cardText(whatsapp)).toContain('Use WhatsApp Web on the computer')
        expect(cardText(cloudflare(null, []))).not.toContain('on the computer')
    })

    it('only says "for free" under an app that costs something', () => {
        const linkedin = { ...cloudflare(null, []), slug: 'linkedin', name: 'LinkedIn', computer: { site: 'LinkedIn' } }

        expect(cardText(linkedin)).toContain('Use LinkedIn on the computer')
        expect(cardText(linkedin)).not.toContain('for free')
    })
})
