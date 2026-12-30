import { foldText, paidAppOfService, SERVICE_CATEGORIES, type PaidAppSlug, type AgentServiceStatus, type AuthMethodSummary, type ServiceCategory, type ServiceSearchResultView, type VaultCatalogAppView, type VaultUsagePriceView, type WorkspaceVaultEntry } from '@rerun/contracts'

// An app of the catalog as "Vault and connectors" lists it, whichever door it was opened from: the
// workspace's Vault (the menu) or a coworker's apps.
export type Connector = {
    slug: string
    name: string
    category: ServiceCategory
    summary: string
    can: string
    icon: string | null
    featuredRank: number | null
    // Connected with a key pasted in the sheet rather than a sign-in.
    requiresSecrets: boolean
    // Known from the Vault's catalog; a coworker's door reads them when its sheet opens.
    authMethods: AuthMethodSummary[] | null
    // From a coworker's door: what it holds of the app.
    installStatus: AgentServiceStatus | null
    // A paid app (LinkedIn Pro, WhatsApp Pro, Slack): connected on its own screen.
    paidApp?: PaidAppSlug | null
    // An app Rerun pays per call (X), from the Vault's catalog: what one post costs on the credit.
    usagePrice: VaultUsagePriceView | null
    // Only Rerun's team turns it on for a workspace: its sheet opens the support instead of a sign-in.
    needsTeamActivation?: boolean
}

// The order of the sections on the page, the apps people connect most first.
const CATEGORY_ORDER: readonly ServiceCategory[] = ['productivity', 'crm', 'marketing', 'payments', 'dev', 'analytics', 'ecommerce', 'seo', 'other']

// How many apps a section shows before "See all".
export const SECTION_PREVIEW = 4

const categoryOf = (category: string): ServiceCategory => ((SERVICE_CATEGORIES as readonly string[]).includes(category) ? (category as ServiceCategory) : 'other')

export const isCategory = (value: string | undefined): value is ServiceCategory => (SERVICE_CATEGORIES as readonly (string | undefined)[]).includes(value)

export function fromSearchResult(view: ServiceSearchResultView): Connector {
    return { slug: view.slug, name: view.name, category: categoryOf(view.category), summary: view.summary, can: view.can ?? '', icon: view.icon, featuredRank: view.featuredRank ?? null, requiresSecrets: view.requiresSecrets, authMethods: null, installStatus: view.installStatus, paidApp: paidAppOfService(view.slug), usagePrice: null, needsTeamActivation: view.needsTeamActivation }
}

export const recommendedMethod = (methods: AuthMethodSummary[]) => methods.find(method => method.recommended) ?? methods[0] ?? null

export function fromVaultCatalog(app: VaultCatalogAppView): Connector {
    return { slug: app.slug, name: app.name, category: categoryOf(app.category), summary: app.summary, can: app.can, icon: app.icon, featuredRank: app.featuredRank, requiresSecrets: recommendedMethod(app.authMethods)?.requiresSecrets ?? false, authMethods: app.authMethods, installStatus: null, paidApp: app.paidApp ?? null, usagePrice: app.usagePrice ?? null, needsTeamActivation: app.needsTeamActivation }
}

export function featuredConnectors(connectors: readonly Connector[]): Connector[] {
    return connectors.filter(connector => connector.featuredRank !== null).sort((a, b) => (a.featuredRank ?? 0) - (b.featuredRank ?? 0))
}

export function connectorSections(connectors: readonly Connector[]): { category: ServiceCategory; connectors: Connector[] }[] {
    return CATEGORY_ORDER.flatMap(category => {
        const list = connectors.filter(connector => connector.category === category)
        return list.length ? [{ category, connectors: list }] : []
    })
}

// The apps whose name or line holds every word typed, accents and case aside, names first.
export function searchConnectors(connectors: readonly Connector[], query: string): Connector[] {
    const words = foldText(query).split(/\s+/).filter(Boolean)
    if (words.length === 0) return []
    const matches = (text: string) => words.every(word => foldText(text).includes(word))
    const byName = connectors.filter(connector => matches(connector.name))
    const bySummary = connectors.filter(connector => !byName.includes(connector) && matches(`${connector.name} ${connector.summary}`))
    return [...byName, ...bySummary]
}

// What a row shows at its end: "+" to connect or add, the chevron to open what the Vault holds, the
// check of an app the coworker has, or a plain "Reconnect" for an entry that lost its sign-in.
type RowAction = 'add' | 'open' | 'added' | 'reconnect'
export type RowState = { action: RowAction; detail: { text: string; tone: 'muted' | 'destructive' } | null }

export type RowWords = { disconnected: string; toConnect: string }

// From the Vault: its first entry of the app decides the row.
export function vaultRowState(entries: readonly WorkspaceVaultEntry[], words: RowWords): RowState {
    const signedOut = entries.find(entry => entry.state === 'signedOut')
    if (signedOut) return { action: 'reconnect', detail: { text: words.disconnected, tone: 'destructive' } }
    const connected = entries.find(entry => entry.state === 'connected')
    if (connected) return { action: 'open', detail: connected.account ? { text: connected.account, tone: 'muted' } : null }
    if (entries.length > 0) return { action: 'add', detail: { text: words.toConnect, tone: 'muted' } }
    return { action: 'add', detail: null }
}

// From a coworker: what it holds of the app.
export function coworkerRowState(connector: Connector, words: RowWords): RowState {
    if (connector.installStatus === 'active') return { action: 'added', detail: null }
    if (connector.installStatus === 'needs_auth') return { action: 'add', detail: { text: words.toConnect, tone: 'muted' } }
    return { action: 'add', detail: null }
}

// "Name this account" once an app is added to the Vault, as the web asks it (RER-1666): the name its
// sign-in reported (`@northwind.studio`, an email), else the app and a number (`Gmail 2`).
export type AccountNaming = { suggestion: string; reported: string | null; others: string[] }

export function accountNaming(entry: Pick<WorkspaceVaultEntry, 'id' | 'account'>, sameApp: readonly Pick<WorkspaceVaultEntry, 'id' | 'account'>[], app: string): AccountNaming {
    const siblings = sameApp.filter(other => other.id !== entry.id)
    return {
        suggestion: entry.account ?? (siblings.length > 0 ? `${app} ${siblings.length + 1}` : app),
        reported: entry.account,
        // An account with no name of its own shows as the app: that name is taken too.
        others: [...new Set(siblings.map(other => other.account ?? app))],
    }
}
