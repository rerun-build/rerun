'use client'

import { vaultAccountLabel, type ServiceCategory, type VaultEntryView, type VaultListing } from '@rerun/contracts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Icon } from '@/components/ui/icon'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollFade } from '@rerun/ui/primitives'
import { useCatalogServices } from '@/hooks/useCatalogServices'
import { RefusalError, useThrownText } from '@/hooks/useErrorText'
import { LockKeyholeIcon, PlusIcon, SearchIcon } from '@/lib/icons'
import { resolveServiceIcon, serviceIconProps } from '@/lib/services/icons'
import { NO_CATALOG_FILTERS, isPremiumApp, passesCatalogFilters } from '@/lib/services/catalog-filters'
import { Badge } from '@rerun/ui/primitives'
import { ConnectionTestBadge, type ConnectionTestState } from '@/components/services/ConnectionTestSteps'
import { FilteredOutNotice, usePremiumFilterOffered } from '@/components/services/ThirdPartyFilter'
import type { VaultSetupState } from './vault-setup-driver'
import { VaultAddCustom, VaultAppSetup, vaultAppTitle, type VaultAddKind } from './VaultAddApp'
import { VaultEntryActions, VaultEntryCoworkers, VaultEntryDetail, VaultEntrySubtitle, VaultEntryTitle, type SignInAttempt } from './VaultEntryDetail'
import { AppIcon } from '@/components/apps/PaidAppViews'
import { PaidAccountStatusBadge, VaultPaidAccountActions, VaultPaidAccountDetail } from './VaultPaidAccountDetail'
import type { VaultCatalogApp, VaultPaidAccount } from '@/lib/vault/types'
import { showsConnectionHealth, VaultHealthBadge } from './VaultConnectionHealth'
import { neverSignedIn, type VaultEntryHealth, type VaultTestStage } from '@/lib/vault/health'
import type { VaultUsage } from './VaultCoworkerFaces'
import { customEntryIcon, vaultGroupOf } from './vault-text'
import type { AppSlug } from '@/lib/apps/types'
import { appInfo } from '@/lib/apps/catalog'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { renameVaultEntryAction } from '@/app/api/_actions/vault.actions'
import { VaultAppsAside, type VaultSection } from './VaultAppsAside'
import { catalogAppMatches, ConnectedGrid, NoMatch, VaultCategoryApps, VaultDiscover, VaultSearchApps, type VaultListItem } from './VaultAppsPage'
import { VaultNameDriveAccount } from './VaultDriveAccess'
import { VaultNameAccount } from './VaultNameAccount'

// What the right of the Vault shows: the section the column opened, or a page of its own. `setup` is the
// app being connected, with the entry its form's first submit created.
type VaultPage =
    | { kind: 'section' }
    | { kind: 'detail'; id: string }
    | { kind: 'coworkers'; id: string }
    | { kind: 'name'; id: string }
    | { kind: 'paid'; connectionId: string }
    | { kind: 'custom'; addKind: VaultAddKind }
    | { kind: 'setup'; app: VaultCatalogApp; state: VaultSetupState }

const SECTION: VaultPage = { kind: 'section' }
const setUp = (app: VaultCatalogApp): VaultPage => ({ kind: 'setup', app, state: { itemId: null, agentIds: [], onItem: () => {} } })

type Props = {
    listing: VaultListing | null
    paid?: VaultPaidAccount[]
    error: unknown
    onChanged: () => Promise<void>
    loadCatalog: () => Promise<VaultCatalogApp[]>
    // The catalog as it was last read, shown while it is read again.
    lastCatalog?: VaultCatalogApp[] | null
    // An entry or a paid account to open on, as list_vault names it.
    initialEntryId?: string
    // An app of the catalog to open on (Billing, the workspace menu): its first account, or its sign-in.
    initialAppSlug?: string
    // Tests an entry's connection on the box, and keeps what it found there.
    testEntry?: (id: string) => Promise<VaultEntryHealth>
}

async function renameEntryInVault(id: string, name: string) {
    const res = await renameVaultEntryAction(id, name)
    if (!res.ok) throw new RefusalError(res)
}

const HEALTH_STEP_MS = 700
const TEST_STEP: Record<VaultTestStage, number> = { authorized: 0, connected: 1, operational: 2 }

export function VaultPanel({ listing: loaded, paid = [], error, onChanged, loadCatalog, lastCatalog = null, initialEntryId, initialAppSlug, testEntry }: Props) {
    const t = useTranslations('vault')
    const tServices = useTranslations('services')
    const thrownText = useThrownText()
    // A test run here shows at once, until the Vault read again brings back what the box kept (`seen`:
    // what it held when the test started). A box that keeps nothing goes on showing the test.
    const [tested, setTested] = useState<Record<string, { health: VaultEntryHealth; seen: string }>>({})
    const [running, setRunning] = useState<Record<string, VaultTestStage>>({})
    const listing = useMemo(() => {
        const shown = (entry: VaultEntryView) => {
            const test = tested[entry.id]
            return test && test.seen === JSON.stringify(entry.health ?? null) ? { ...entry, health: test.health } : entry
        }
        return loaded && { ...loaded, entries: loaded.entries.map(shown) }
    }, [loaded, tested])
    const healthSeen = (id: string) => JSON.stringify(loaded?.entries.find(entry => entry.id === id)?.health ?? null)
    const runTest = async (id: string) => {
        if (!testEntry) return
        const seen = healthSeen(id)
        setRunning(current => ({ ...current, [id]: 'authorized' }))
        const timers = (['connected', 'operational'] as const).map((stage, index) => setTimeout(() => setRunning(current => (current[id] ? { ...current, [id]: stage } : current)), (index + 1) * HEALTH_STEP_MS))
        try {
            const health = await testEntry(id)
            setTested(current => ({ ...current, [id]: { health, seen } }))
            // A test can sign an entry out (a revoked Composio account): its status comes from the box.
            await onChanged()
        } catch (err) {
            toast.error(thrownText(err, t('errors.changeFailed')))
        } finally {
            timers.forEach(clearTimeout)
            setRunning(current => {
                const next = { ...current }
                delete next[id]
                return next
            })
        }
    }
    const healthOf = (id: string) => (testEntry ? { running: running[id] ?? null, onTest: () => void runTest(id) } : undefined)

    const [catalog, setCatalog] = useState<VaultCatalogApp[] | null>(lastCatalog)
    const [catalogError, setCatalogError] = useState<unknown>(null)
    const [catalogAttempt, setCatalogAttempt] = useState(0)
    useEffect(() => {
        let cancelled = false
        loadCatalog().then(
            apps => !cancelled && setCatalog(apps),
            err => !cancelled && setCatalogError(err),
        )
        return () => {
            cancelled = true
        }
    }, [loadCatalog, catalogAttempt])
    const readAgain = () => {
        if (catalogError) {
            setCatalogError(null)
            setCatalogAttempt(attempt => attempt + 1)
        }
        if (!loaded) void onChanged()
    }

    const slugs = useMemo(() => [...new Set((listing?.entries ?? []).flatMap(entry => (entry.slug ? [entry.slug] : [])))], [listing])
    const { resolved: services } = useCatalogServices(slugs)
    const iconOf = (entry: VaultEntryView, size: 'xs' | 'sm' | 'md' = 'sm') => {
        const row = entry.slug ? services.get(entry.slug) : undefined
        if (row) return <Icon {...serviceIconProps(row.icon, row.category)} size={size} />
        return <Icon icon={customEntryIcon(entry)} size={size} />
    }

    const [pickedSection, setSection] = useState<VaultSection>('discover')
    const [query, setQuery] = useState('')
    const [filters, setFilters] = useState(NO_CATALOG_FILTERS)
    const premiumOffered = usePremiumFilterOffered()
    const [asked, setPage] = useState<VaultPage>(initialEntryId ? { kind: 'detail', id: initialEntryId } : SECTION)
    const reloadThenOpen = async (next: VaultPage) => {
        await onChanged()
        setPage(next)
    }
    // Leaving a sign-in its form already stored goes through a reload, so the entry shows and is never added twice.
    const go = (next: VaultPage) => (asked.kind === 'setup' && asked.state.itemId ? void reloadThenOpen(next) : setPage(next))
    const items = useVaultListItems({ listing, paid, iconOf, running, onOpen: id => go({ kind: 'detail', id }), onOpenPaid: connectionId => go({ kind: 'paid', connectionId }) })
    // Installed goes away with the last thing the Vault held: the panel falls back on Discover with it.
    const section: VaultSection = pickedSection === 'installed' && listing && items.length === 0 ? 'discover' : pickedSection
    const askedKey = asked.kind === 'detail' || asked.kind === 'coworkers' || asked.kind === 'name' ? asked.id : asked.kind === 'paid' ? asked.connectionId : null
    const askedGone = askedKey !== null && !!listing && !listing.entries.some(entry => entry.id === askedKey) && !paid.some(account => account.connectionId === askedKey)
    const page: VaultPage = askedGone ? SECTION : asked

    // Opened on an app: once the Vault and its catalog are read, the app's first account, or its sign-in.
    const [appToOpen, setAppToOpen] = useState(initialAppSlug ?? null)
    if (appToOpen && listing && catalog) {
        setAppToOpen(null)
        const account = listing.entries.find(entry => entry.slug === appToOpen)
        const app = catalog.find(candidate => candidate.slug === appToOpen)
        if (account) setPage({ kind: 'detail', id: account.id })
        else if (app && !app.paidApp && listing.canAdd) setPage(setUp(app))
        else if (app) setQuery(app.name)
    }
    const openPaidApp = usePaidAppsStore(s => s.openApp)
    // A paid app connects in its own window: the account it adds opens here once the Vault lists it.
    const [awaitingPaid, setAwaitingPaid] = useState<{ slug: AppSlug; known: string[] } | null>(null)
    const landedPaid = awaitingPaid ? paid.find(account => account.slug === awaitingPaid.slug && !awaitingPaid.known.includes(account.connectionId)) : undefined
    if (landedPaid) {
        setAwaitingPaid(null)
        setPage({ kind: 'paid', connectionId: landedPaid.connectionId })
    }
    const connect = (app: VaultCatalogApp) => {
        if (!app.paidApp) return go(setUp(app))
        setAwaitingPaid({ slug: app.paidApp, known: paid.map(account => account.connectionId) })
        openPaidApp(app.paidApp)
    }

    // Derived rather than synced: an entry deleted here, or gone on a reload, drops the panel back to its section.
    const selected = page.kind === 'detail' || page.kind === 'coworkers' || page.kind === 'name' ? listing?.entries.find(entry => entry.id === page.id) : undefined
    // Only an app account is named after its sign-in, and only by a machine that can rename it: a server
    // or a key opens on its own page.
    const namingStep = page.kind === 'name' && selected?.kind === 'service' && listing?.canRename && listing
    const selectedPaid = page.kind === 'paid' || page.kind === 'detail' ? paid.find(account => account.connectionId === (page.kind === 'paid' ? page.connectionId : page.id)) : undefined
    const setup = page.kind === 'setup' ? page : undefined
    const sectionKey = `section:${query.trim() ? 'search' : section}`
    const stepKey =
        page.kind === 'setup' ? `setup:${page.app.slug}` : page.kind === 'custom' ? 'custom' : namingStep ? `name:${selected.id}` : page.kind === 'coworkers' && selected ? `coworkers:${selected.id}` : (selected?.id ?? selectedPaid?.connectionId ?? sectionKey)
    const depth = stepKey === sectionKey ? 0 : page.kind === 'coworkers' ? 2 : 1
    const back = () => go(SECTION)

    // A test the Vault has never run lists no tools: it runs once, quietly, when the account opens.
    const testedQuietly = useRef(new Set<string>())
    const quietCandidate = page.kind === 'detail' && selected && testEntry && selected.status === 'active' && selected.canChange && showsConnectionHealth(selected) && !selected.health?.tools && !running[selected.id] ? selected.id : null
    useEffect(() => {
        if (!quietCandidate || !testEntry || testedQuietly.current.has(quietCandidate)) return
        testedQuietly.current.add(quietCandidate)
        const seen = healthSeen(quietCandidate)
        testEntry(quietCandidate).then(
            health => {
                setTested(current => ({ ...current, [quietCandidate]: { health, seen } }))
                if (health.problem) void onChanged()
            },
            // Nothing to say: the count stays, and the test of the page says why when it is run.
            () => {},
        )
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [quietCandidate])

    // What the page under the header is doing, kept here because the header shows it: the key a form
    // is testing, the sign-in under way. Each belongs to the page it was started on.
    const [test, setTest] = useState<{ step: string; state: ConnectionTestState } | null>(null)
    const [signIn, setSignIn] = useState<{ step: string; attempt: SignInAttempt } | null>(null)
    const selectedRun = selected ? running[selected.id] : undefined
    const testHere = test?.step === stepKey ? test.state : selectedRun ? { phase: 'testing' as const, step: TEST_STEP[selectedRun] } : null
    const signInHere = signIn?.step === stepKey ? signIn.attempt : null
    const reportTest = (state: ConnectionTestState | null) => setTest(state ? { step: stepKey, state } : null)
    const reportSignIn = (attempt: SignInAttempt | null) => setSignIn(attempt ? { step: stepKey, attempt } : null)
    // An entry the form already stored (kept through an outage) opens on the way back, so it is never added twice.
    const leaveSetup = () => (setup?.state.itemId ? void reloadThenOpen({ kind: 'detail', id: setup.state.itemId }) : setPage(SECTION))
    // A connected account is named before anything else; leaving that page keeps the name its sign-in reported.
    const addedThenOpen = (id: string) => reloadThenOpen({ kind: 'name', id })
    const named = async (id: string, name: string) => {
        try {
            await renameEntryInVault(id, name)
            await onChanged()
            setPage({ kind: 'detail', id })
        } catch (err) {
            toast.error(thrownText(err, t('errors.changeFailed')))
        }
    }
    const namingProps = (entry: VaultEntryView) => {
        const siblings = (listing?.entries ?? []).filter(other => other.slug === entry.slug && other.id !== entry.id)
        return {
            app: entry.name,
            icon: iconOf(entry),
            suggestion: entry.label ?? (siblings.length > 0 ? `${entry.name} ${siblings.length + 1}` : entry.name),
            reported: entry.label,
            others: siblings.flatMap(other => vaultAccountLabel(other) ?? []),
            onSave: (name: string) => named(entry.id, name),
        }
    }

    const shownCatalog = useMemo(() => catalog && catalog.filter(app => passesCatalogFilters(filters, { thirdParty: app.thirdParty, premium: isPremiumApp(app) })), [catalog, filters])
    const catalogAppOf = (slug: string | null | undefined) => (slug ? catalog?.find(app => app.slug === slug) : undefined)
    const addReason = listing && !listing.canAdd ? t('reasons.manageAny') : undefined
    const sectionLabel = section === 'discover' ? t('title') : section === 'installed' ? t('apps.installed') : tServices(`categories.${section}`)
    const toSection = { onBack: back, backLabel: sectionLabel }
    const searched = query.trim() ? (shownCatalog ?? []).filter(app => catalogAppMatches(app, query)) : []
    const inCategory = (category: ServiceCategory, apps: VaultCatalogApp[] | null) => (apps ?? []).filter(app => app.category === category)

    const header =
        setup && listing
            ? {
                  icon: <Icon {...serviceIconProps(setup.app.icon, setup.app.category)} size="md" />,
                  title: vaultAppTitle(setup.app, listing),
                  description: setup.app.summary,
                  actions: testHere && <ConnectionTestBadge state={testHere} />,
                  onBack: leaveSetup,
                  backLabel: sectionLabel,
              }
            : page.kind === 'custom'
              ? { icon: PlusIcon, title: t('addPage.title'), description: t('description'), ...toSection }
              : selectedPaid && listing
                ? { icon: <AppIcon slug={selectedPaid.slug} size="md" />, title: selectedPaid.name, description: selectedPaid.label, actions: <VaultPaidAccountActions account={selectedPaid} listing={listing} />, ...toSection }
                : namingStep
                  ? { icon: iconOf(selected, 'md'), title: t('naming.title'), description: selected.name }
                  : page.kind === 'coworkers' && selected
                    ? { icon: iconOf(selected, 'md'), title: t('apps.coworkers'), description: [selected.name, vaultAccountLabel(selected)].filter(Boolean).join(' · '), onBack: () => setPage({ kind: 'detail', id: selected.id }), backLabel: selected.name }
                    : selected && listing
                      ? {
                            icon: iconOf(selected, 'md'),
                            title: <VaultEntryTitle key={selected.id} entry={selected} onChanged={onChanged} />,
                            description: <VaultEntrySubtitle key={selected.id} entry={selected} listing={listing} onChanged={onChanged} />,
                            actions: <VaultEntryActions entry={selected} listing={listing} test={testHere} signIn={signInHere} onSignIn={reportSignIn} />,
                            ...toSection,
                        }
                      : query.trim()
                        ? { icon: SearchIcon, title: t('apps.searchTitle'), description: t('apps.results', { count: searched.length }) }
                        : section === 'installed'
                          ? { icon: LockKeyholeIcon, title: t('apps.installed'), description: t('apps.appCount', { count: items.length }) }
                          : section !== 'discover'
                            ? { icon: resolveServiceIcon(null, section), title: tServices(`categories.${section}`), description: t('apps.appCount', { count: inCategory(section, shownCatalog).length }) }
                            : { icon: LockKeyholeIcon, title: t('title'), description: t('description') }

    const clearFilters = () => setFilters(NO_CATALOG_FILTERS)
    const sectionPane = () => {
        const apps = { connected: items, onConnect: connect, addReason }
        if (catalogError && catalog === null && section !== 'installed') return <ReadError error={catalogError} onRetry={readAgain} className="m-4 w-auto" />
        if (query.trim()) {
            const hidden = (catalog ?? []).filter(app => catalogAppMatches(app, query)).length
            return <VaultSearchApps apps={searched} {...apps} empty={hidden > 0 ? <FilteredOutNotice count={hidden} onClear={clearFilters} /> : <NoMatch query={query} />} />
        }
        if (section === 'installed')
            return (
                <ScrollFade className="@container min-h-0 flex-1 p-4">
                    <ConnectedGrid items={items} />
                </ScrollFade>
            )
        if (section === 'discover') return <VaultDiscover catalog={listing ? shownCatalog : null} {...apps} onCategory={setSection} />
        return <VaultCategoryApps key={section} category={section} apps={inCategory(section, shownCatalog)} {...apps} empty={<FilteredOutNotice count={inCategory(section, catalog).length} onClear={clearFilters} />} />
    }

    const pane = (
        <>
            <DialogHeaderBar {...header} page={{ key: stepKey, depth }} />
            <div className="flex min-h-0 flex-1 flex-col">
                <PanelSteps stepKey={stepKey} depth={depth}>
                    {setup && listing ? (
                        <VaultAppSetup app={setup.app} setup={setup.state} onAdded={addedThenOpen} onTestChange={reportTest} />
                    ) : page.kind === 'custom' && listing ? (
                        <VaultAddCustom kind={page.addKind} onKind={addKind => setPage({ kind: 'custom', addKind })} onChanged={onChanged} onAdded={addedThenOpen} />
                    ) : selectedPaid && listing ? (
                        <VaultPaidAccountDetail account={selectedPaid} listing={listing} onBack={back} onChanged={onChanged} />
                    ) : namingStep ? (
                        selected.driveFolders !== undefined ? (
                            <VaultNameDriveAccount key={selected.id} entry={selected} {...namingProps(selected)} />
                        ) : (
                            <VaultNameAccount key={selected.id} {...namingProps(selected)} />
                        )
                    ) : page.kind === 'coworkers' && selected && listing ? (
                        <VaultEntryCoworkers entry={selected} listing={listing} onChanged={onChanged} />
                    ) : selected && listing ? (
                        <VaultEntryDetail
                            entry={selected}
                            listing={listing}
                            app={catalogAppOf(selected.slug) ?? null}
                            iconOf={size => iconOf(selected, size)}
                            accounts={listing.entries.filter(entry => (selected.slug ? entry.slug === selected.slug : entry.id === selected.id))}
                            onOpen={(id, attempt) => {
                                setPage({ kind: 'detail', id })
                                if (attempt) setSignIn({ step: id, attempt })
                            }}
                            onCoworkers={() => setPage({ kind: 'coworkers', id: selected.id })}
                            onAddAccount={catalogAppOf(selected.slug)?.multiInstance ? () => connect(catalogAppOf(selected.slug) as VaultCatalogApp) : undefined}
                            signIn={signInHere}
                            onSignIn={reportSignIn}
                            onTestChange={reportTest}
                            onBack={back}
                            onChanged={onChanged}
                            health={healthOf(selected.id)}
                        />
                    ) : !listing && error ? (
                        <ReadError error={error} onRetry={readAgain} className="m-4 w-auto" />
                    ) : !listing && askedKey ? (
                        <DetailSkeleton />
                    ) : (
                        sectionPane()
                    )}
                </PanelSteps>
            </div>
        </>
    )
    if (!listing && error) return pane
    return (
        <div className="@container flex min-h-0 w-full flex-1 flex-col">
            <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] @2xl:grid-cols-[14rem_minmax(0,1fr)] @2xl:grid-rows-1">
                <VaultAppsAside
                    section={page.kind === 'section' ? section : null}
                    onSection={next => {
                        setSection(next)
                        setQuery('')
                        go(SECTION)
                    }}
                    query={query}
                    onQuery={next => {
                        setQuery(next)
                        go(SECTION)
                    }}
                    filters={filters}
                    onFilters={setFilters}
                    premium={premiumOffered}
                    installed={items.length}
                    catalog={shownCatalog}
                    custom={page.kind === 'custom'}
                    onCustom={() => go({ kind: 'custom', addKind: 'mcp' })}
                    addReason={addReason}
                />
                <div className="flex min-h-0 min-w-0 flex-col">{pane}</div>
            </div>
        </div>
    )
}

type VaultListProps = {
    listing: VaultListing | null
    paid: VaultPaidAccount[]
    onOpenPaid: (connectionId: string) => void
    iconOf: (entry: VaultEntryView, size?: 'xs' | 'sm' | 'md') => React.ReactNode
    onOpen: (id: string) => void
    running: Record<string, VaultTestStage>
}

// Every entry and paid account of the Vault, as its tiles show them.
function useVaultListItems({ listing, paid, iconOf, onOpen, onOpenPaid, running }: VaultListProps): VaultListItem[] {
    const t = useTranslations('vault')
    if (!listing) return []
    const coworkerName = new Map(listing.coworkers.map(coworker => [coworker.id, coworker.name]))
    return [
        ...listing.entries.map(entry => ({
            key: entry.id,
            group: vaultGroupOf(entry) === 'apps' ? ('apps' as const) : ('others' as const),
            appKey: entry.slug ?? entry.id,
            app: entry.name,
            account: entry.kind === 'service' ? vaultAccountLabel(entry) : undefined,
            kindLabel: entry.kind === 'mcp' ? t('addPage.mcp') : entry.api ? t('addPage.api') : t('addPage.secret'),
            icon: (size: 'xs' | 'sm' | 'md') => iconOf(entry, size),
            status: <VaultStatusBadge entry={entry} running={!!running[entry.id]} />,
            attention: entry.status !== 'active' || !!entry.health?.lostAt,
            usage: entry,
            onOpen: () => onOpen(entry.id),
        })),
        ...paid.map(account => ({
            key: account.connectionId,
            group: 'apps' as const,
            // The catalog knows a paid app by its service (`slack-pro`), never by the app (`slack`, a service of its own).
            appKey: appInfo(account.slug).serviceSlug,
            app: account.name,
            account: account.label ?? undefined,
            icon: (size: 'xs' | 'sm' | 'md') => <AppIcon slug={account.slug} size={size} />,
            status: <PaidAccountStatusBadge account={account} />,
            attention: account.status !== 'connected',
            usage: paidUsage(account, coworkerName),
            onOpen: () => onOpenPaid(account.connectionId),
        })),
    ]
}

// A paid account names its coworkers by their hub id; the ones the reader cannot see are only counted.
function paidUsage(account: VaultPaidAccount, coworkerName: Map<string, string>): VaultUsage {
    const seen = account.agentIds.filter(id => coworkerName.has(id))
    return {
        sharedWithAll: false,
        coworkers: seen.map(id => ({ id, engineAgentId: id, name: coworkerName.get(id) as string, spaceId: '' })),
        hiddenCoworkers: account.hiddenAgents + account.agentIds.length - seen.length,
    }
}

// A secret has no connection to report, so a working one carries no badge. A tested connection says
// how far it goes.
export function VaultStatusBadge({ entry, running }: { entry: VaultEntryView; running?: boolean }) {
    const t = useTranslations('vault')
    if (entry.kind !== 'secret' && entry.status === 'active' && (entry.health?.testedAt || running)) return <VaultHealthBadge entry={entry} running={running} />
    if (entry.status === 'active') {
        if (entry.kind === 'secret') return null
        return (
            <Badge size="xs" tone="green" glow={false}>
                {t('status.connected')}
            </Badge>
        )
    }
    if (entry.status === 'needs_auth')
        return (
            <Badge size="xs" tone="orange" glow={false}>
                {neverSignedIn(entry) ? t('status.signInRequired') : t('status.needsAuth')}
            </Badge>
        )
    if (entry.status === 'needs_config')
        return (
            <Badge size="xs" tone="neutral" glow={false}>
                {t('status.needsConfig')}
            </Badge>
        )
    return null
}

// Laid out like the page of an account that loads: its band, then its accounts.
function DetailSkeleton() {
    return (
        <div className="space-y-4 p-4">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-3.5 w-24" />
            <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 2 }, (_, i) => (
                    <Skeleton key={i} className="h-14 rounded-xl" />
                ))}
            </div>
        </div>
    )
}
