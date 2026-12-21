import type { WorkspaceVaultEntry } from '@rerun/contracts'

import { connectorSections, coworkerRowState, featuredConnectors, fromVaultCatalog, searchConnectors, vaultRowState, type Connector } from './connectors-model'

const connector = (over: Partial<Connector>): Connector => ({ slug: 'gmail', name: 'Gmail', category: 'productivity', summary: 'Read and send emails.', can: '', icon: null, featuredRank: null, requiresSecrets: false, authMethods: null, installStatus: null, usagePrice: null, ...over })

const entry = (over: Partial<WorkspaceVaultEntry>): WorkspaceVaultEntry => ({ id: 'v1', kind: 'service', slug: 'gmail', name: 'Gmail', account: null, icon: null, state: 'connected', signsIn: true, sharedWithAll: false, coworkerIds: [], hiddenCoworkers: 0, canChange: true, detail: null, ...over })

const WORDS = { disconnected: 'Disconnected', toConnect: 'To connect' }

describe('the catalog of connectors', () => {
    it('puts the featured apps in their order', () => {
        const list = [connector({ slug: 'notion', featuredRank: 3 }), connector({ slug: 'slack' }), connector({ slug: 'gmail', featuredRank: 1 })]
        expect(featuredConnectors(list).map(app => app.slug)).toEqual(['gmail', 'notion'])
    })

    it('lays the sections out in the order of the page, empty ones left out', () => {
        const list = [connector({ slug: 'stripe', category: 'payments' }), connector({ slug: 'hubspot', category: 'crm' }), connector({ slug: 'gmail' })]
        expect(connectorSections(list).map(section => section.category)).toEqual(['productivity', 'crm', 'payments'])
    })

    it('finds an app by its name before its line, accents and case aside', () => {
        const list = [connector({ slug: 'drive', name: 'Google Drive', summary: 'Files.' }), connector({ slug: 'mail', name: 'Mail', summary: 'Café and Google things.' }), connector({ slug: 'slack', name: 'Slack' })]
        expect(searchConnectors(list, 'goo').map(app => app.slug)).toEqual(['drive', 'mail'])
        expect(searchConnectors(list, 'CAFE').map(app => app.slug)).toEqual(['mail'])
        expect(searchConnectors(list, 'Doctolib')).toEqual([])
    })

    it('reads a key app from its recommended method', () => {
        const key = { id: 'key', label: 'Key', kind: 'key' as const, recommended: true, inputs: [], requiresSecrets: true }
        const app = fromVaultCatalog({ slug: 'stripe', name: 'Stripe', category: 'payments', summary: '', can: '', icon: null, featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [key] })
        expect(app.requiresSecrets).toBe(true)
        expect(fromVaultCatalog({ slug: 'x', name: 'X', category: 'nope', summary: '', can: '', icon: null, featuredRank: null, multiInstance: false, thirdParty: false, authMethods: [] }).category).toBe('other')
    })
})

describe('what a row shows', () => {
    it('from the Vault: reconnect what lost its sign-in, open what is connected, connect the rest', () => {
        expect(vaultRowState([entry({ state: 'signedOut' })], WORDS)).toEqual({ action: 'reconnect', detail: { text: 'Disconnected', tone: 'destructive' } })
        expect(vaultRowState([entry({ account: 'theo@rerun.build' })], WORDS)).toEqual({ action: 'open', detail: { text: 'theo@rerun.build', tone: 'muted' } })
        expect(vaultRowState([entry({ state: 'toConnect' })], WORDS)).toEqual({ action: 'add', detail: { text: 'To connect', tone: 'muted' } })
        expect(vaultRowState([], WORDS)).toEqual({ action: 'add', detail: null })
    })

    it('from a coworker: the check of an app it has', () => {
        expect(coworkerRowState(connector({ installStatus: 'active' }), WORDS).action).toBe('added')
        expect(coworkerRowState(connector({ installStatus: 'needs_auth' }), WORDS)).toEqual({ action: 'add', detail: { text: 'To connect', tone: 'muted' } })
        expect(coworkerRowState(connector({}), WORDS)).toEqual({ action: 'add', detail: null })
    })
})
