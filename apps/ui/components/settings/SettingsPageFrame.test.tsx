import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { SettingsEntry } from './settings-entry'
import type { SettingsSubPage } from './settings-sub-page'

vi.mock('./SettingsNav', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const t = createTranslator({ locale: 'en', messages: await loadMessages('en'), namespace: 'layout.settings' as never }) as (key: string) => string
    return { useSettingsText: () => ({ t, scopeTitle: () => t('scopes.account'), groupTitle: (group: string) => (group === 'account' ? null : t(`groups.${group}`)) }) }
})

const { SettingsPageFrame } = await import('./SettingsPageFrame')

const Glyph = () => null
const members: SettingsEntry = { id: 'members', scope: 'workspace', group: 'team', icon: Glyph, label: 'Members', description: 'Who is in the workspace.' }
const general: SettingsEntry = { id: 'general', scope: 'workspace', group: 'workspace', icon: Glyph, label: 'General', description: '' }
const profile: SettingsEntry = { id: 'profile', scope: 'account', group: 'account', icon: Glyph, label: 'Profile', description: '' }
const apiKeys: SettingsEntry = { id: 'api_keys', scope: 'workspace', group: 'developers', icon: Glyph, label: 'API keys & MCP', description: '' }
const billing: SettingsEntry = { id: 'billing', scope: 'workspace', group: 'plan', icon: Glyph, label: 'Billing', description: '' }
const trail = [
    { label: 'Billing', onClick: () => {} },
    { label: 'Plans', onClick: () => {} },
]

function breadcrumb(entry: SettingsEntry, subPage: SettingsSubPage | null = null, compact = false) {
    const html = renderToStaticMarkup(
        <SettingsPageFrame entry={entry} subPage={subPage} compact={compact}>
            {null}
        </SettingsPageFrame>,
    )
    const nav = html.match(/<nav[^>]*aria-label="Breadcrumb"[^>]*>(.*?)<\/nav>/)?.[1] ?? ''
    const crumbs = [...nav.matchAll(/<(button|span)[^>]*>([^<]*)<\/\1>/g)].map(([, tag, label]) => (tag === 'button' ? `[${label}]` : label))
    return crumbs.map(label => label.replace(/&amp;/g, '&')).join(' › ')
}

describe('the path above the title of a page of Settings', () => {
    it('says where the page sits, and nothing in it is a way back', () => {
        expect(breadcrumb(members)).toBe('Workspace settings › Team')
        expect(breadcrumb(general)).toBe('Workspace settings')
        expect(breadcrumb(profile)).toBe('My account')
    })

    it('goes back to the page a step was opened from, under the name of the page in Settings', () => {
        expect(breadcrumb(apiKeys, { key: 'new', title: 'New key', onBack: () => {} })).toBe('Workspace settings › Developers › [API keys & MCP]')
        expect(breadcrumb(billing, { key: 'credits', title: 'Credits', onBack: () => {} })).toBe('Workspace settings › Plan › [Billing]')
    })

    it('makes each page of a trail a way back', () => {
        expect(breadcrumb(billing, { key: 'pro', title: 'Pro', onBack: () => {}, trail })).toBe('Workspace settings › Plan › [Billing] › [Plans]')
    })

    it('offers no way back from a step that has none, and does not name the page again', () => {
        expect(breadcrumb(billing, { key: 'cancel:done', title: 'Subscription cancelled', trail })).toBe('Workspace settings › Plan')
        expect(breadcrumb(billing, { key: 'success', title: 'Billing' })).toBe('Workspace settings › Plan')
    })

    it('keeps only the way back on a phone, where the bar above already leads to the list', () => {
        expect(breadcrumb(billing, { key: 'pro', title: 'Pro', onBack: () => {}, trail }, true)).toBe('[Billing] › [Plans]')
        expect(breadcrumb(apiKeys, { key: 'new', title: 'New key', onBack: () => {} }, true)).toBe('[API keys & MCP]')
        expect(breadcrumb(members, null, true)).toBe('Workspace settings › Team')
    })
})
