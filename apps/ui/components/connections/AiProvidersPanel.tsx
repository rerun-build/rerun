'use client'

import { useCan, useRoleCan } from '@/hooks/useCan'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { enableSmartRoutingForAllAction } from '@/app/api/_actions/workspace-connection.actions'
import { invalidateLoadedAgentContexts } from '@/hooks/useAgentContext'
import { useErrorText } from '@/hooks/useErrorText'
import { useBrand } from '@/components/brand/BrandProvider'
import { AddProviderPage } from '@/components/connections/AddProviderPage'
import { AddCustomProviderPage } from '@/components/connections/custom/AddCustomProviderPage'
import { AddAzureProviderPage } from '@/components/connections/azure/AddAzureProviderPage'
import { AiProvidersAside, AiSectionBody, useSectionHeader } from '@/components/connections/AiProvidersList'
import { ConnectionDetail } from '@/components/connections/ConnectionDetail'
import { DefaultModelPicker } from '@/components/connections/DefaultModelPicker'
import { useClaudePlanOffered, useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import { RenewPlanLink, SourceAvatar, SourceStatus, SourceSubtitle } from '@/components/connections/SourceBits'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { EditableName } from '@/components/ui/editable-name'
import { Icon } from '@/components/ui/icon'
import { PanelSection } from '@/components/ui/panel-list'
import { PANEL_CARD, PanelRow, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { useBoardStore } from '@/stores/board.store'
import {
    keyProviders,
    connectMethod,
    planProviders,
    providerPitch,
    sourceKind,
    effectiveDefault,
    isCreditExhausted,
    isPlanEnded,
    isRerunNotIncluded,
    isRerunPaused,
    isUsable,
    modelName,
    sourceSummary,
    type AddableProvider,
    type RerunCredit,
    type SourceKind,
} from '@/lib/engine/ai-sources'
import { providerGlyph } from '@/lib/engine/provider-icons'
import type { BoxBackupModels, BoxConnection, BoxDefault } from '@/lib/engine/types'
import { AI_SECTIONS, type AiSection } from '@/lib/settings/panels'
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { RERUN_CONNECTION_ID, type BoxRoutes, type ModelRoute } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { Stripes } from '@rerun/ui/primitives'
import { shortDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useCallback, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'

const BRAND_STRIPES = 'color-mix(in oklab, var(--color-brand) 6%, transparent)'
const ORANGE_STRIPES = 'color-mix(in oklab, var(--warning) 6%, transparent)'

type ConnectionsPage = { kind: 'list' } | { kind: 'add'; provider: AddableProvider } | { kind: 'detail'; connectionId: string; reconnect?: boolean }

// `reconnect` is set when the provider turned the credential away: it is still on file, so the
// connection reads as connected and would otherwise offer no way to sign in again.
export type InitialConnection = { connectionId: string; reconnect: boolean }

// The workspace's AI providers: a menu of sections (the routing of models, the subscriptions, the API
// keys) with the Rerun credit at its foot, and the page of the section beside it. Opening a source or
// adding one drills down into the panel, and the dialog's header follows: it goes back, and shows the
// page's icon, title and description.
export function AiProvidersPanel({
    initialConnection,
    onInitialConnectionConsumed,
    initialAddProvider,
    onInitialAddProviderConsumed,
    initialSection,
    onInitialSectionConsumed,
}: {
    // A chat error asking to sign a connection in again lands straight on that connection.
    initialConnection?: InitialConnection | null
    onInitialConnectionConsumed?: () => void
    // The model picker names a provider to add, so the panel opens on its form.
    initialAddProvider?: AddableProvider | null
    onInitialAddProviderConsumed?: () => void
    // A shortcut that promises an addition (an API key, a plan) opens on the section that holds it.
    initialSection?: AiSection | null
    onInitialSectionConsumed?: () => void
}) {
    const t = useTranslations('connections')
    const tDialog = useTranslations('dialogs.aiProviders')
    const errorText = useErrorText()
    const { connections, boxDefault, backups, routes, spaceRoutes, boxRoutingOffered, routingOffered, opencodeOffered, customOffered, grokOffered, antigravityOffered, kimiOffered, azureOffered, azureSignInOffered, microsoftOffered, loading, create, update, updateKeys, signedIn, remove, setDefault, setBackups, setRoutes, setSpaceRoutes } = useWorkspaceConnections({ revalidate: true })
    const spaces = useBoardStore(state => state.spaces)
    const tBoard = useTranslations('builder.contextMenu')
    const credit = useRerunCredit()
    const needsPlan = useNeedsPlanToConnect()
    const claudePlanOffered = useClaudePlanOffered()
    const readOnlyReason = useCan('ai.providers') ? undefined : t('panel.adminOnly')
    const defaultReadOnlyReason = useCan('ai.routing') ? undefined : t('panel.adminOnly')
    const routesByRole = useRoleCan('ai.routing')
    const providersOpen = useWorkspaceFeature('aiProviders')
    const routingReadOnlyReason = routesByRole && providersOpen ? undefined : t('panel.adminOnly')
    const [page, setPage] = useState<ConnectionsPage>({ kind: 'list' })
    const [section, setSection] = useState<AiSection>('models')
    const sectionHeader = useSectionHeader(section === 'included' ? 'models' : section)

    useEffect(() => {
        if (!initialConnection) return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPage({ kind: 'detail', ...initialConnection })
        onInitialConnectionConsumed?.()
    }, [initialConnection, onInitialConnectionConsumed])

    useEffect(() => {
        if (!initialAddProvider) return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (initialAddProvider !== 'claude' || claudePlanOffered) setPage({ kind: 'add', provider: initialAddProvider })
        onInitialAddProviderConsumed?.()
    }, [initialAddProvider, onInitialAddProviderConsumed, claudePlanOffered])

    useEffect(() => {
        if (!initialSection) return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSection(initialSection)
        setPage({ kind: 'list' })
        onInitialSectionConsumed?.()
    }, [initialSection, onInitialSectionConsumed])

    // Derived rather than synced: a connection that disappeared (deleted here, or gone on a
    // refresh) simply drops the panel back to the list.
    const selected = page.kind === 'detail' ? connections.find(c => c.id === page.connectionId) : undefined
    const stepKey = page.kind === 'add' ? `add:${page.provider}` : (selected?.id ?? 'list')
    const current = effectiveDefault(boxDefault)
    const rerunConnection = connections.find(c => c.id === RERUN_CONNECTION_ID)
    // The menu shows where the open page lives, a link straight onto a connection or a form included,
    // and going back lands there.
    const menuSection = page.kind === 'add' ? sectionOf(page.provider) : selected ? sectionOf(selected.provider) : section
    // Same rule as the engine's: the first connection plugged in adopts the default.
    const willBecomeBoxDefault = !boxDefault && connections.every(c => c.id === RERUN_CONNECTION_ID || !c.connected)

    const open = (connectionId: string) => setPage({ kind: 'detail', connectionId })
    const add = (provider: AddableProvider) => setPage({ kind: 'add', provider })
    const back = () => {
        setSection(menuSection)
        setPage({ kind: 'list' })
    }

    const createFromPage = useCallback((params: Parameters<typeof create>[0]) => create(params, 'add_provider'), [create])
    const rename = useCallback((connectionId: string, name: string) => update(connectionId, { name }), [update])
    const addedProvider = page.kind === 'add' ? page.provider : null
    const signedInFromPage = useCallback((connectionId: string) => signedIn(connectionId, addedProvider ?? 'grok', 'add_provider'), [signedIn, addedProvider])
    const signedInAgain = useCallback(async (connectionId: string) => ({ success: (await signedIn(connectionId, connections.find(connection => connection.id === connectionId)?.provider ?? 'grok', 'reconnect')) !== null }), [signedIn, connections])

    const renameFromHeader = (connectionId: string, name: string) =>
        void rename(connectionId, name).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.saveFailed')))
        })

    // The sections sit side by side at the top level, a tenth apart, so moving through the menu slides
    // down or up in its order while a page opened from one still goes forward.
    const depth = stepKey === 'list' ? AI_SECTIONS.indexOf(menuSection) / 10 : 1
    const subPage = { onBack: back, backLabel: tDialog('title') }
    // The Rerun credit's section is the page of its connection, so it wears that connection's header.
    const shown = selected ?? (page.kind === 'list' && section === 'included' ? rerunConnection : undefined)
    const header =
        page.kind === 'add'
            ? { ...subPage, icon: <Icon size="md" icon={providerGlyph(page.provider)} />, title: providerPitch(page.provider, t).title, description: providerPitch(page.provider, t).hint }
            : shown
              ? {
                    ...(selected && subPage),
                    icon: <Icon size="md" icon={providerGlyph(shown.provider)} />,
                    title:
                        shown.id === RERUN_CONNECTION_ID || readOnlyReason ? (
                            shown.name
                        ) : (
                            <EditableName name={shown.name} onRename={name => renameFromHeader(shown.id, name)} className="text-base leading-snug" inputClassName="h-[1.375rem] rounded-md px-1.5 py-0 text-base md:text-base" />
                        ),
                    description: <SourceSubtitle source={shown} credit={credit} />,
                    actions: <SourceStatus source={shown} credit={credit} />,
                }
              : sectionHeader

    const pickDefault = (pick: BoxDefault) =>
        void setDefault(pick).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.defaultFailed')))
        })

    const saveBackups = (next: BoxBackupModels) =>
        void setBackups(next).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.backupsFailed')))
        })

    const saveRoutes = (next: BoxRoutes) =>
        void setRoutes(next).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.routesFailed')))
        })
    const routeEveryCoworker = () =>
        enableSmartRoutingForAllAction()
            .then(result => {
                if (!result.success) return void toast.error(errorText(result, t('errors.smartRoutingForAllFailed')))
                invalidateLoadedAgentContexts()
                if (result.failed.length > 0) toast.warning(t('panel.routes.forAllFailed', { count: result.failed.length, names: result.failed.join(', ') }))
                else toast.success(result.switched > 0 ? t('panel.routes.forAllDone', { count: result.switched }) : t('panel.routes.forAllAlready'))
            })
            .catch(() => void toast.error(t('errors.smartRoutingForAllFailed')))
    const saveSpaceRoutes = (spaceId: string, next: ModelRoute[] | null) =>
        void setSpaceRoutes(spaceId, next).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.routesFailed')))
        })
    // An engine older than routes per Box offers none.
    const boxes = boxRoutingOffered ? spaces.map(space => ({ id: space.id, name: space.name || tBoard('untitledBox'), routes: spaceRoutes[space.id] ?? null })) : []
    // An engine older than Smart routing has no Routes to show.
    const routesSection = routingOffered
        ? { list: routes.routes, onSave: (list: ModelRoute[]) => saveRoutes({ ...routes, routes: list }), enabled: routes.enabled, onEnabledChange: (enabled: boolean) => saveRoutes({ ...routes, enabled }), onUseForAll: routeEveryCoworker, boxes, onBoxChange: saveSpaceRoutes }
        : undefined

    const offeredPlans = planProviders(opencodeOffered, { claude: claudePlanOffered, grok: grokOffered, antigravity: antigravityOffered, kimi: kimiOffered, microsoft: microsoftOffered })
    // The list's step is the section, so moving through the menu slides the page and its header too.
    const pageKey = stepKey === 'list' ? section : stepKey

    return (
        <AiProvidersAside
            active={menuSection}
            onSelect={next => {
                setSection(next)
                setPage({ kind: 'list' })
            }}
            connections={connections}
            credit={credit}
        >
        <DialogHeaderBar {...header} page={{ key: pageKey, depth }} />
        <PanelSteps stepKey={pageKey} depth={depth}>
            {page.kind === 'add' && page.provider === 'custom' ? (
                <AddCustomProviderPage onCreate={createFromPage} onOpen={open} takenNames={connections.map(c => c.name)} willBecomeBoxDefault={willBecomeBoxDefault} />
            ) : page.kind === 'add' && page.provider === 'azure' ? (
                <AddAzureProviderPage onCreate={createFromPage} onSignedIn={signedInFromPage} onOpen={open} takenNames={connections.map(c => c.name)} willBecomeBoxDefault={willBecomeBoxDefault} signInOffered={azureSignInOffered} />
            ) : page.kind === 'add' ? (
                <AddProviderPage key={page.provider} provider={page.provider} onCreate={createFromPage} onOpen={open} onRename={rename} onSignedIn={signedInFromPage} takenNames={connections.map(c => c.name)} willBecomeBoxDefault={willBecomeBoxDefault} onUseGoogleKey={() => add('google')} />
            ) : selected ? (
                <ConnectionDetail
                    connection={selected}
                    credit={credit}
                    defaultModel={current.connectionId === selected.id ? current.model : null}
                    reconnectRequested={page.kind === 'detail' && page.reconnect === true}
                    onReconnected={() => open(selected.id)}
                    onBack={back}
                    onUpdate={update}
                    onUpdateKeys={(id, body) => updateKeys(id, body, 'reconnect')}
                    onSignedIn={signedInAgain}
                    onDelete={remove}
                    onUseGoogleKey={needsPlan ? undefined : () => add('google')}
                    readOnlyReason={readOnlyReason}
                />
            ) : loading ? (
                <ConnectionsSkeleton />
            ) : section === 'included' && rerunConnection ? (
                <ConnectionDetail
                    connection={rerunConnection}
                    credit={credit}
                    defaultModel={current.connectionId === RERUN_CONNECTION_ID ? current.model : null}
                    onBack={back}
                    onUpdate={update}
                    onUpdateKeys={(id, body) => updateKeys(id, body, 'reconnect')}
                    onSignedIn={signedInAgain}
                    onDelete={remove}
                    readOnlyReason={readOnlyReason}
                />
            ) : (
                <AiSectionBody
                    section={section === 'included' ? 'models' : section}
                    connections={connections}
                    current={current}
                    credit={credit}
                    backups={backups}
                    readOnlyReason={readOnlyReason}
                    defaultReadOnlyReason={defaultReadOnlyReason}
                    routingReadOnlyReason={routingReadOnlyReason}
                    onAdd={needsPlan ? undefined : add}
                    plans={offeredPlans}
                    keys={keyProviders(customOffered, azureOffered)}
                    onOpen={open}
                    onPickDefault={pickDefault}
                    onSaveBackups={saveBackups}
                    routes={routesSection}
                />
            )}
        </PanelSteps>
        </AiProvidersAside>
    )
}

export function Group({ title, addMenu, children }: { title: string; addMenu?: ReactNode; children: ReactNode }) {
    return (
        <PanelSection label={title} aside={addMenu}>
            {children}
        </PanelSection>
    )
}

type DefaultRowProps = {
    connections: BoxConnection[]
    current: BoxDefault
    credit: RerunCredit
    onPick: (pick: BoxDefault) => void
    onFix: (connectionId: string) => void
    readOnlyReason?: string
}

export function DefaultRow({ connections, current, credit, onPick, onFix, readOnlyReason }: DefaultRowProps) {
    const t = useTranslations('connections')
    const tManaged = useTranslations('managed.credit')
    const { name: brandName } = useBrand()
    const locale = useLocale()
    const source = connections.find(c => c.id === current.connectionId)
    const broken = source && !isUsable(source, credit)
    const planEnded = source && isPlanEnded(source)
    const creditGone = source && isCreditExhausted(source, credit)
    const creditPaused = source && isRerunPaused(source, credit)
    const creditNotIncluded = source && isRerunNotIncluded(source, credit)
    const canChange = connections.some(c => isUsable(c, credit))

    const description = !broken
        ? t('panel.default.via', { source: source?.name ?? brandName })
        : creditNotIncluded
          ? credit.closed
              ? t(canChange ? 'panel.default.noAiPick' : 'panel.default.noAiAdd')
              : credit.managed
              ? tManaged('notGiven', { manager: brandName })
              : t(canChange ? 'panel.default.notIncludedPick' : 'panel.default.notIncludedAdd')
          : creditPaused
          ? canChange
              ? t('panel.default.pausedPick')
              : t('panel.default.pausedAdd')
          : creditGone
            ? credit.managed
              ? tManaged(canChange ? 'defaultPick' : 'defaultAdd', { manager: brandName })
              : credit.resetAt
                ? t(canChange ? 'panel.default.usedUpOnPick' : 'panel.default.usedUpOnAdd', { date: shortDate(credit.resetAt, locale) })
                : t(canChange ? 'panel.default.usedUpNextMonthPick' : 'panel.default.usedUpNextMonthAdd')
            : t('panel.default.stopped', { source: source.name })

    return (
        <div className="relative overflow-hidden rounded-xl">
            <Stripes fade="right" color={broken ? ORANGE_STRIPES : BRAND_STRIPES} />
            <PanelRow
                className={cn('relative', broken && 'bg-warning/5')}
                leading={<SourceAvatar provider={source?.provider ?? 'rerun'} />}
                title={modelName(current.connectionId, current.model, brandName, connections)}
                description={description}
                actions={
                    <>
                        {planEnded && <RenewPlanLink size="xs" />}
                        {broken && !planEnded && !creditGone && !creditNotIncluded && (
                            <TooltipDisabledReason reason={readOnlyReason}>
                                <Button size="xs" variant="outline" disabled={!!readOnlyReason} onClick={() => onFix(source.id)}>
                                    {connectMethod(source.provider) === 'key' ? t('addProvider.addKey') : t('status.signInAgain')}
                                </Button>
                            </TooltipDisabledReason>
                        )}
                        <TooltipDisabledReason reason={readOnlyReason ?? (canChange ? undefined : t('panel.default.noOtherModel'))}>
                            <DefaultModelPicker connections={connections} current={current} credit={credit} onPick={onPick}>
                                <Button size="xs" variant={broken && canChange ? 'default' : 'outline'} disabled={!canChange || !!readOnlyReason}>
                                    {t('panel.default.change')}
                                    <ChevronDownIcon className="size-3" />
                                </Button>
                            </DefaultModelPicker>
                        </TooltipDisabledReason>
                    </>
                }
            />
            <BorderBeam pattern="arcs" tone={broken ? 'orange' : 'brand'} />
        </div>
    )
}

export function SourceRow({ source, credit, onClick, children }: { source: BoxConnection; credit: RerunCredit; onClick: () => void; children?: ReactNode }) {
    const t = useTranslations('connections')
    const locale = useLocale()
    return (
        <PanelRow
            onClick={onClick}
            leading={<SourceAvatar provider={source.provider} />}
            title={source.name}
            description={sourceSummary(source, credit, t, locale)}
            actions={
                <>
                    <SourceStatus source={source} credit={credit} />
                    <ChevronRightIcon className="ms-1 size-4 text-muted-foreground" />
                </>
            }
        >
            {children}
        </PanelRow>
    )
}

export function EmptyPitch({ text, actions }: { text: string; actions: ReactNode }) {
    return (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed px-3 py-5 text-center">
            <span className="text-xs text-muted-foreground">{text}</span>
            <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>
        </div>
    )
}

export function AddButton({ label, ...props }: ComponentProps<typeof Button> & { label: string }) {
    return (
        <Button size="xs" variant="secondary" {...props}>
            <PlusIcon className="size-3" />
            {label}
        </Button>
    )
}

const SECTION_OF_KIND = { included: 'included', plan: 'plans', key: 'keys' } as const satisfies Record<SourceKind, AiSection>

function sectionOf(provider: string): AiSection {
    return SECTION_OF_KIND[sourceKind(provider)]
}

function ConnectionsSkeleton() {
    return (
        <div className="space-y-6 p-4">
            {[1, 1, 1, 2].map((rows, group) => (
                <div key={group} className="space-y-2.5">
                    <Skeleton className="h-3.5 w-24" />
                    <div className={cn('overflow-hidden', PANEL_CARD)}>
                        {Array.from({ length: rows }, (_, i) => (
                            <div key={i} className="group/row flex items-center gap-3 ps-4">
                                <Skeleton className="size-9 rounded-md" />
                                <div className={cn('flex flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                                    <div className="flex-1 space-y-1.5">
                                        <Skeleton className="h-3.5 w-28" />
                                        <Skeleton className="h-2.5 w-40" />
                                    </div>
                                    <Skeleton className="h-4 w-12 rounded-full" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    )
}
