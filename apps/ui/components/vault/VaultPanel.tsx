'use client'

import { vaultAccountLabel, type VaultEntryView, type VaultListing } from '@rerun/contracts'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

import { AddButton } from '@/components/connections/AiProvidersPanel'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { PanelScroller } from '@/components/ui/panel-list'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCatalogServices } from '@/hooks/useCatalogServices'
import { RefusalError, useThrownText } from '@/hooks/useErrorText'
import { KeyIcon, LockKeyholeIcon, PlusIcon, SearchIcon, ServerIcon } from '@/lib/icons'
import { serviceIconProps } from '@/lib/services/icons'
import { Badge, ScrollFade, StatusDot, useIsMobile } from '@rerun/ui/primitives'
import { ConnectionTestBadge, type ConnectionTestState } from '@/components/services/ConnectionTestSteps'
import type { VaultSetupState } from './vault-setup-driver'
import { VaultAddApp, VaultAppSetup, vaultAppTitle, type VaultAddKind } from './VaultAddApp'
import { VaultEmpty } from './VaultEmpty'
import { VaultEntryActions, VaultEntryDetail, VaultEntrySubtitle, VaultEntryTitle, type SignInAttempt } from './VaultEntryDetail'
import { AppIcon } from '@/components/apps/PaidAppViews'
import { PaidAccountStatusBadge, VaultPaidAccountActions, VaultPaidAccountDetail } from './VaultPaidAccountDetail'
import type { VaultPaidAccount } from '@/app/api/_services/vault-apps.service'
import type { VaultCatalogApp } from '@/app/api/_services/vault-install.service'
import { VaultHealthBadge } from './VaultConnectionHealth'
import { neverSignedIn, type VaultEntryHealth, type VaultTestStage } from '@/lib/vault/health'
import type { VaultUsage } from './VaultCoworkerFaces'
import { matchesVaultQuery, vaultGroupOf } from './vault-text'
import type { AppSlug } from '@/lib/apps/types'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { renameVaultEntryAction } from '@/app/api/_actions/vault.actions'
import { VaultAsideNav, VaultList, vaultNavOrder, type VaultListItem } from './VaultList'
import { VaultNameAccount } from './VaultNameAccount'

// `setup` is the app being set up, with the entry its form's first submit created; `fromCatalog` when it
// was picked on the Add page, which back returns to.
type AppSetup = { app: VaultCatalogApp; state: VaultSetupState; fromCatalog: boolean }
type VaultPage = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'name'; id: string } | { kind: 'paid'; connectionId: string } | { kind: 'add'; addKind?: VaultAddKind; setup?: AppSetup }

const setUp = (app: VaultCatalogApp, fromCatalog: boolean): VaultPage => ({ kind: 'add', addKind: 'app', setup: { app, state: { itemId: null, agentIds: [], onItem: () => {} }, fromCatalog } })

// Past this many entries the list gets a search field: a handful is read at a glance.
const SEARCH_FROM = 8

type Props = {
    listing: VaultListing | null
    paid?: VaultPaidAccount[]
    error: string | null
    onChanged: () => Promise<void>
    // The lab has no session to read the catalog with.
    loadPopularApps?: () => Promise<VaultCatalogApp[]>
    // An entry or a paid account to open on, as list_vault names it.
    initialEntryId?: string
    // Tests an entry's connection on the box, and keeps what it found there.
    testEntry?: (id: string) => Promise<VaultEntryHealth>
}

async function renameEntryInVault(id: string, name: string) {
    const res = await renameVaultEntryAction(id, name)
    if (!res.ok) throw new RefusalError(res)
}

const HEALTH_STEP_MS = 700
const TEST_STEP: Record<VaultTestStage, number> = { authorized: 0, connected: 1, operational: 2 }

export function VaultPanel({ listing: loaded, paid = [], error, onChanged, loadPopularApps, initialEntryId, testEntry }: Props) {
    const t = useTranslations('vault')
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
    const runTest = async (id: string) => {
        if (!testEntry) return
        const seen = JSON.stringify(loaded?.entries.find(entry => entry.id === id)?.health ?? null)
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
    const slugs = useMemo(() => [...new Set((listing?.entries ?? []).flatMap(entry => (entry.slug ? [entry.slug] : [])))], [listing])
    const { resolved: catalog } = useCatalogServices(slugs)
    const iconOf = (entry: VaultEntryView, size: 'xs' | 'sm' | 'md' = 'sm') => {
        const row = entry.slug ? catalog.get(entry.slug) : undefined
        if (row) return <Icon {...serviceIconProps(row.icon, row.category)} size={size} />
        return <Icon icon={entry.kind === 'secret' ? KeyIcon : ServerIcon} size={size} />
    }
    const [asked, setPage] = useState<VaultPage>(initialEntryId ? { kind: 'detail', id: initialEntryId } : { kind: 'list' })
    const reloadThenOpen = async (next: VaultPage) => {
        await onChanged()
        setPage(next)
    }
    // Leaving a sign-in its form already stored goes through a reload, so the entry shows and is never added twice.
    const go = (next: VaultPage) => (asked.kind === 'add' && asked.setup?.state.itemId ? void reloadThenOpen(next) : setPage(next))
    // Past a phone's width the accounts stay listed beside the one open, so there is no list page: the
    // first account opens, also in place of one the Vault no longer holds.
    const aside = !useIsMobile()
    const navItems = useVaultListItems({ listing, paid, query: '', iconOf, running, onOpen: id => go({ kind: 'detail', id }), onOpenPaid: connectionId => go({ kind: 'paid', connectionId }) })
    const firstKey = aside ? vaultNavOrder(navItems)[0]?.key : undefined
    const askedKey = asked.kind === 'detail' || asked.kind === 'name' ? asked.id : asked.kind === 'paid' ? asked.connectionId : null
    const askedGone = askedKey !== null && !!listing && !listing.entries.some(entry => entry.id === askedKey) && !paid.some(account => account.connectionId === askedKey)
    const page: VaultPage = (asked.kind === 'list' || askedGone) && firstKey ? { kind: 'detail', id: firstKey } : asked
    const [query, setQuery] = useState('')
    // Kept here rather than in the empty state, which unmounts on every trip to the Add page.
    const [popularApps, setPopularApps] = useState<VaultCatalogApp[] | null>(null)
    const openPaidApp = usePaidAppsStore(s => s.openApp)
    // A paid app picked on the Add page connects in its own window: the account it adds opens here once the Vault lists it.
    const [awaitingPaid, setAwaitingPaid] = useState<{ slug: AppSlug; known: string[] } | null>(null)
    const landedPaid = awaitingPaid ? paid.find(account => account.slug === awaitingPaid.slug && !awaitingPaid.known.includes(account.connectionId)) : undefined
    if (landedPaid) {
        setAwaitingPaid(null)
        setPage({ kind: 'paid', connectionId: landedPaid.connectionId })
    }

    // Derived rather than synced: an entry deleted here, or gone on a reload, drops the panel back to the list.
    const selected = page.kind === 'detail' || page.kind === 'name' ? listing?.entries.find(entry => entry.id === page.id) : undefined
    // Only an app account is named after its sign-in, and only by a machine that can rename it: a server
    // or a key opens on its own page.
    const namingStep = page.kind === 'name' && selected?.kind === 'service' && listing?.canRename && listing
    const selectedPaid = page.kind === 'paid' || page.kind === 'detail' ? paid.find(account => account.connectionId === (page.kind === 'paid' ? page.connectionId : page.id)) : undefined
    const setup = page.kind === 'add' ? page.setup : undefined
    const stepKey = page.kind === 'add' ? (setup ? `add:${setup.app.slug}` : 'add') : namingStep ? `name:${selected.id}` : (selected?.id ?? selectedPaid?.connectionId ?? 'list')
    const depth = stepKey === 'list' || (aside && page.kind !== 'add') ? 0 : setup?.fromCatalog ? 2 : 1
    const back = () => setPage({ kind: 'list' })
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
    const leaveSetup = () => {
        if (setup?.state.itemId) return void reloadThenOpen({ kind: 'detail', id: setup.state.itemId })
        setPage(setup?.fromCatalog ? { kind: 'add', addKind: 'app' } : { kind: 'list' })
    }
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

    const addReason = listing && !listing.canAdd ? t('reasons.manageAny') : undefined
    const empty = listing?.entries.length === 0 && paid.length === 0

    const toBack = { backLabel: t('title') }
    const header =
        setup && listing
            ? {
                  icon: <Icon {...serviceIconProps(setup.app.icon, setup.app.category)} size="md" />,
                  title: vaultAppTitle(setup.app, listing),
                  description: setup.app.summary,
                  actions: testHere && <ConnectionTestBadge state={testHere} />,
                  onBack: leaveSetup,
                  backLabel: setup.fromCatalog ? t('addPage.title') : t('title'),
              }
            : page.kind === 'add'
              ? { icon: PlusIcon, title: t('addPage.title'), description: t('description'), onBack: back, ...toBack }
              : selectedPaid && listing
                ? { icon: <AppIcon slug={selectedPaid.slug} size="md" />, title: selectedPaid.name, description: selectedPaid.label, actions: <VaultPaidAccountActions account={selectedPaid} listing={listing} />, ...(aside ? {} : { onBack: back, ...toBack }) }
                : namingStep
                  ? { icon: iconOf(selected, 'md'), title: t('naming.title'), description: selected.name, ...(aside ? {} : { onBack: back, ...toBack }) }
                  : selected && listing
                  ? {
                        icon: iconOf(selected, 'md'),
                        title: <VaultEntryTitle key={selected.id} entry={selected} onChanged={onChanged} />,
                        description: <VaultEntrySubtitle key={selected.id} entry={selected} listing={listing} onChanged={onChanged} />,
                        actions: <VaultEntryActions entry={selected} listing={listing} test={testHere} signIn={signInHere} onSignIn={reportSignIn} />,
                        ...(aside ? {} : { onBack: back, ...toBack }),
                    }
                  : {
                        icon: LockKeyholeIcon,
                        title: t('title'),
                        description: t('description'),
                        actions: listing && !empty && (
                            <TooltipDisabledReason reason={addReason}>
                                <AddButton label={t('add')} disabled={!!addReason} onClick={() => setPage({ kind: 'add' })} />
                            </TooltipDisabledReason>
                        ),
                    }

    const pane = (
        <>
            <DialogHeaderBar {...header} page={{ key: stepKey, depth }} />
            <div className="flex min-h-0 flex-1 flex-col">
                <PanelSteps stepKey={stepKey} depth={depth}>
                    {setup && listing ? (
                        <VaultAppSetup app={setup.app} setup={setup.state} onAdded={addedThenOpen} onTestChange={reportTest} />
                    ) : page.kind === 'add' && listing ? (
                        <VaultAddApp
                            kind={page.addKind ?? 'app'}
                            onKind={addKind => setPage({ kind: 'add', addKind })}
                            onPick={app => setPage(setUp(app, true))}
                            onChanged={onChanged}
                            onPaidApp={slug => {
                                setAwaitingPaid({ slug, known: paid.map(account => account.connectionId) })
                                back()
                                openPaidApp(slug)
                            }}
                            onAdded={addedThenOpen}
                        />
                    ) : selectedPaid && listing ? (
                        <VaultPaidAccountDetail account={selectedPaid} listing={listing} onBack={back} onChanged={onChanged} />
                    ) : namingStep ? (
                        <VaultNameAccount key={selected.id} {...namingProps(selected)} />
                    ) : selected && listing ? (
                        <VaultEntryDetail
                            entry={selected}
                            listing={listing}
                            signIn={signInHere}
                            onSignIn={reportSignIn}
                            onTestChange={reportTest}
                            onBack={back}
                            onChanged={onChanged}
                            health={healthOf(selected.id)}
                        />
                    ) : !listing ? (
                        error ? <p className="p-4 text-sm text-muted-foreground">{error}</p> : <VaultSkeleton aside={aside} />
                    ) : empty ? (
                        <PanelScroller className="flex flex-col p-4">
                            <VaultEmpty addReason={addReason} apps={popularApps} onApps={setPopularApps} loadApps={loadPopularApps} onPick={app => setPage(setUp(app, false))} onAdd={addKind => setPage({ kind: 'add', addKind })} />
                        </PanelScroller>
                    ) : (
                        <ScrollFade className="min-h-0 flex-1 p-4">
                            <div className="space-y-4">
                                {listing.entries.length >= SEARCH_FROM && (
                                    <div className="relative">
                                        <SearchIcon className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                        <Input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('search')} className="ps-8" aria-label={t('search')} />
                                    </div>
                                )}
                                <VaultListShown listing={listing} paid={paid} query={query} iconOf={iconOf} onOpen={id => setPage({ kind: 'detail', id })} onOpenPaid={connectionId => setPage({ kind: 'paid', connectionId })} running={running} />
                            </div>
                        </ScrollFade>
                    )}
                </PanelSteps>
            </div>
        </>
    )
    if (!aside || (!listing && error)) return pane
    return (
        <div className="grid min-h-0 w-full flex-1 grid-cols-[15rem_minmax(0,1fr)]">
            {listing ? (
                <VaultAsideNav items={navItems} activeKey={page.kind === 'detail' || page.kind === 'name' ? page.id : page.kind === 'paid' ? page.connectionId : null} adding={page.kind === 'add'} addReason={addReason} onAdd={() => go({ kind: 'add' })} />
            ) : (
                <VaultAsideSkeleton />
            )}
            <div className="flex min-h-0 min-w-0 flex-col">{pane}</div>
        </div>
    )
}

type VaultListProps = {
    listing: VaultListing
    paid: VaultPaidAccount[]
    onOpenPaid: (connectionId: string) => void
    query: string
    iconOf: (entry: VaultEntryView, size?: 'xs' | 'sm' | 'md') => React.ReactNode
    onOpen: (id: string) => void
    running: Record<string, VaultTestStage>
}

function VaultListShown({ listing, paid, query, iconOf, onOpen, onOpenPaid, running }: VaultListProps) {
    const t = useTranslations('vault')
    const items = useVaultListItems({ listing, paid, query, iconOf, onOpen, onOpenPaid, running })
    if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t('noMatch')}</p>
    return <VaultList items={items} />
}

// Every entry and paid account the query keeps, as the lists of the Vault show them.
function useVaultListItems({ listing, paid, query, iconOf, onOpen, onOpenPaid, running }: Omit<VaultListProps, 'listing'> & { listing: VaultListing | null }): VaultListItem[] {
    const t = useTranslations('vault')
    if (!listing) return []
    const coworkerName = new Map(listing.coworkers.map(coworker => [coworker.id, coworker.name]))
    return [
        ...listing.entries
            .filter(entry => matchesVaultQuery(entry, query))
            .map(entry => ({
                key: entry.id,
                group: vaultGroupOf(entry) === 'apps' ? ('apps' as const) : ('others' as const),
                appKey: entry.slug ?? entry.id,
                app: entry.name,
                account: entry.kind === 'service' ? vaultAccountLabel(entry) : undefined,
                kindLabel: entry.kind === 'mcp' ? t('addPage.mcp') : t('addPage.secret'),
                icon: (size: 'xs' | 'sm' | 'md') => iconOf(entry, size),
                status: <VaultStatusBadge entry={entry} running={!!running[entry.id]} dot />,
                attention: entry.status !== 'active' || !!entry.health?.lostAt,
                usage: entry,
                onOpen: () => onOpen(entry.id),
            })),
        ...paid
            .filter(account => [account.name, account.label ?? ''].some(text => text.toLowerCase().includes(query.trim().toLowerCase())))
            .map(account => ({
                key: account.connectionId,
                group: 'apps' as const,
                appKey: account.slug,
                app: account.name,
                account: account.label ?? undefined,
                icon: (size: 'xs' | 'sm' | 'md') => <AppIcon slug={account.slug} size={size} />,
                status: <PaidAccountStatusBadge account={account} dot />,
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
// In the list, where almost every app is connected, `dot` says it with a green dot instead of a word.
export function VaultStatusBadge({ entry, running, dot }: { entry: VaultEntryView; running?: boolean; dot?: boolean }) {
    const t = useTranslations('vault')
    if (entry.kind !== 'secret' && entry.status === 'active' && (entry.health?.testedAt || running)) return <VaultHealthBadge entry={entry} running={running} />
    if (entry.status === 'active') {
        if (entry.kind === 'secret') return null
        if (dot) return <StatusDot tone="success" label={t('status.connected')} title={t('status.connected')} className="m-1" />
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

// Laid out like what loads: the page of an account beside the column, or the list on a phone.
function VaultSkeleton({ aside }: { aside: boolean }) {
    if (!aside) return <div className="space-y-1.5 p-4">{Array.from({ length: 6 }, (_, i) => <SkeletonTwoLines key={i} framed />)}</div>
    return (
        <div className="space-y-3 p-4">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-14 w-full rounded-md" />
            <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-12 rounded-md" />
                ))}
            </div>
        </div>
    )
}

function VaultAsideSkeleton() {
    return (
        <div className="flex min-h-0 flex-col border-e bg-muted/30">
            <div className="border-b p-2">
                <Skeleton className="h-8 w-full rounded-md" />
            </div>
            <div className="space-y-1 p-2 pt-4">{Array.from({ length: 7 }, (_, i) => <SkeletonTwoLines key={i} />)}</div>
        </div>
    )
}

function SkeletonTwoLines({ framed }: { framed?: boolean }) {
    return (
        <div className={framed ? 'flex items-center gap-3 rounded-md border p-3' : 'flex items-center gap-2 px-2 py-1.5'}>
            <Skeleton className="size-8 rounded-md" />
            <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-28 max-w-full" />
                <Skeleton className="h-2.5 w-20 max-w-full" />
            </div>
        </div>
    )
}
