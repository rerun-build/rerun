'use client'

import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { parseServiceRegistryKey } from '@rerun/contracts'

import { getServiceAlternativesAction, getServiceDetailsAction, installServiceAction, resetServiceConnectionAction, uninstallServiceAction } from '@/app/api/_actions/services.actions'
import { patchAgentMcpServersAction } from '@/app/api/_actions/agent.actions'
import { removeCustomMcpServerAction } from '@/app/api/_actions/custom-mcp.actions'
import { McpOAuthAuthorize } from '@/components/agent/McpOAuthAuthorize'
import { McpServerEditor } from '@/components/agent/McpServerEditor'
import type { SignInStart } from '@/components/services/connect-link/connect-link'
import { openPendingSignInPopup } from '@/components/services/sign-in-popup'
import { setConnectorServices } from '@/hooks/useConnectorServices'
import { refreshMcpServerStatuses, useMcpServerStatuses } from '@/hooks/useMcpServerStatuses'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineMcpServer } from '@/lib/engine/types'
import { PanelEditorBody, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelSteps } from '@/components/ui/panel-steps'
import { RequestConnectorDialog } from '@/components/services/RequestConnectorDialog'
import { ServiceAlternatives } from '@/components/services/ServiceAlternatives'
import { ServiceConfigForm } from '@/components/services/ServiceConfigForm'
import { useAskCoworkerInBrowser } from '@/components/services/useAskCoworkerInBrowser'
import { ConnectionTestBadge, type ConnectionTestState } from '@/components/services/ConnectionTestSteps'
import { ServiceList } from '@/components/services/ServiceList'
import { TeamActivationRow } from '@/components/services/TeamActivation'
import { CatalogSearchBar, FilteredOutNotice, usePremiumFilterOffered } from '@/components/services/ThirdPartyFilter'
import { NO_CATALOG_FILTERS, isPremiumApp, passesCatalogFilters } from '@/lib/services/catalog-filters'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { serviceIconProps } from '@/lib/services/icons'
import { MAX_OFFERED_ALTERNATIVES } from '@/lib/services/alternatives'
import { customMcpSignIn } from '@/lib/services/custom-mcp'
import type { AppTarget, AuthMethodSummary, ComposioTarget, CustomMcpServer, InstalledService, ManagedTarget, OAuthTarget, ServiceAlternative, ServiceDetails } from '@/lib/services/types'
import { Loader2Icon, ServerIcon } from '@/lib/icons'
import { PanelScroller } from '@/components/ui/panel-list'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CoworkerVaultAvailable, useCoworkerVault, useVaultIcons } from '@/components/vault/CoworkerVaultSection'
import { useCatalogServices } from '@/hooks/useCatalogServices'
import { addonsOf, type AddonSlug } from '@/components/addons/addon'
import { CoworkerAddonScreen } from '@/components/addons/CoworkerAddonScreen'
import { useAddons } from '@/components/addons/useAddons'
import { AddonTile } from '@/components/agent/AddonTile'
import { AppTileCard, AppsHeading, TILE_GRID, TileSkeletons, type TileHandlers } from '@/components/agent/AppTiles'
import { type AppTile, addonMatches, groupTiles, isTileOf, takenSlugs, tileMatches, toTiles, vaultEntryMatches } from '@/components/agent/apps-tab'
import { useAppsCatalog } from '@/components/agent/useAppsCatalog'
import { appOfService } from '@/lib/apps/catalog'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

type AgentPanelServicesProps = {
    agentId: string
    agentName: string
}

type AuthTargets = { oauth?: OAuthTarget; managed?: ManagedTarget; composio?: ComposioTarget; app?: AppTarget }

type SetupTarget = {
    slug: string
    // The account being set up; absent while a new account has not been allocated yet.
    key?: string
    newInstance?: boolean
    name: string
    category: string
    icon: string | null
    authMethods: AuthMethodSummary[]
    initialMethodId?: string
    initialAuthTarget?: AuthTargets
    // Only Rerun's team turns it on: its screen opens the support instead of a sign-in.
    needsTeamActivation?: boolean
    alternatives: ServiceAlternative[]
}

// A custom server is edited where it is listed, with the same editor as the MCP tab. The sign-in
// window opens inside the Connect click, before anything is fetched, or the browser blocks it.
type CustomStep = ({ kind: 'connect'; server: CustomMcpServer } & SignInStart) | { kind: 'edit'; server: EngineMcpServer }

function pendingAuthTarget(targets: AuthTargets): AuthTargets | undefined {
    return targets.oauth || targets.managed || targets.composio || targets.app ? { oauth: targets.oauth, managed: targets.managed, composio: targets.composio, app: targets.app } : undefined
}

function toSetupTarget(details: ServiceDetails, icon: string | null, alternatives: ServiceAlternative[]): SetupTarget {
    return {
        slug: details.slug,
        key: details.key,
        name: details.name,
        category: details.category,
        icon,
        authMethods: details.authMethods,
        initialMethodId: details.installedMethodId,
        initialAuthTarget: details.installStatus === 'needs_auth' ? pendingAuthTarget(details) : undefined,
        needsTeamActivation: details.needsTeamActivation,
        alternatives,
    }
}

type Confirm = { title: string; description: string; label: string; onConfirm: () => Promise<void> }

// Services tab: browse the library and manage installed services. Reuses the exact
// same ServiceConfigForm shown inline in chat, so config is identical on both sides.
export function AgentPanelServices({ agentId, agentName }: AgentPanelServicesProps) {
    const boxManageReason = useAgentPermissionReason('apps.connect', agentId)
    const t = useTranslations('agent.agentPanelServices')
    const tMcp = useTranslations('services.customMcp')
    const errorText = useErrorText()
    const [installed, setInstalled] = useState<InstalledService[]>([])
    const [custom, setCustom] = useState<CustomMcpServer[]>([])
    const [customStep, setCustomStep] = useState<CustomStep | null>(null)
    const { statuses: customStatuses } = useMcpServerStatuses(agentId)
    const { query, setQuery, isSearchActive, searchLoading, searchResults, searchError, retrySearch, browseServices, browseHasMore, browseLoading, browseError, retryBrowse, resetBrowse, sentinelRef } = useAppsCatalog(agentId)
    const [filters, setFilters] = useState(NO_CATALOG_FILTERS)
    const premiumOffered = usePremiumFilterOffered()
    const [loading, setLoading] = useState(true)
    // Until the apps were listed once, an app already installed would be offered as a new one.
    const [listed, setListed] = useState(false)
    const [loadError, setLoadError] = useState<unknown>(null)
    const latestLoad = useRef(0)
    const [setupTarget, setSetupTarget] = useState<SetupTarget | null>(null)
    const [setupTest, setSetupTest] = useState<ConnectionTestState | null>(null)
    const [swapping, setSwapping] = useState<string | null>(null)
    const [swapError, setSwapError] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [reconnecting, setReconnecting] = useState<string | null>(null)
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    const source = useAddons()
    const [addon, setAddon] = useState<AddonSlug | null>(null)
    // Bumped after every change of the list, so the Vault section below reads its own state again.
    const [revision, setRevision] = useState(0)
    const canManage = useCanOnAgent('apps.connect', agentId)
    const askCoworker = useAskCoworkerInBrowser(customStep?.kind === 'connect' ? customStep.server.displayName : (setupTarget?.name ?? ''), { id: agentId })
    const manageReason = canManage ? undefined : boxManageReason

    // Reload the installed section and re-seed the first browse page. Called on mount and after
    // any (un)install, so an app that was just added leaves the library.
    const load = useCallback(async () => {
        const request = ++latestLoad.current
        setLoading(true)
        try {
            const { services, custom: customServers } = await readBootPartFor('agentConnectors', agentId)
            if (request !== latestLoad.current) return
            setInstalled(services)
            setCustom(customServers)
            setListed(true)
            setLoadError(null)
            setConnectorServices(agentId, services, customServers)
            resetBrowse()
        } catch (err) {
            if (request !== latestLoad.current) return
            setLoadError(err)
        }
        setLoading(false)
        setRevision(r => r + 1)
    }, [agentId, resetBrowse])

    // A paid app's account reconnected or signed out in its own window moves the status of its tile.
    const paidAppsRevision = usePaidAppsStore(s => s.revision)
    useEffect(() => {
        load()
    }, [load, paidAppsRevision])

    const coworkerVault = useCoworkerVault(agentId, revision, load, setError)

    const onInstall = useCallback(
        async (key: string, authTarget?: AuthTargets) => {
            const { slug } = parseServiceRegistryKey(key)
            const [details, alternatives] = await Promise.all([getServiceDetailsAction(agentId, key), getServiceAlternativesAction([slug])])
            if (!details) return
            const icon = [...installed, ...browseServices, ...searchResults].find(s => s.slug === slug)?.icon ?? null
            const target = { ...toSetupTarget(details, icon, alternatives[slug] ?? []), ...(authTarget ? { initialAuthTarget: authTarget } : {}) }
            setSwapError(null)
            // Already compiled and only waiting on the sign-in → the form opens straight on
            // Connect rather than recompiling the service to rediscover a target we already hold.
            if (target.initialAuthTarget || target.needsTeamActivation) {
                setSetupTarget(target)
                return
            }
            // A single method with no fields → install straight away (OAuth sign-in or
            // skill-only); an OAuth method then returns needs_auth → open the connect step.
            // Anything with fields or a choice of methods → open the config form.
            const single = details.authMethods.length === 1 ? details.authMethods[0] : null
            if (single && single.inputs.length === 0) {
                const res = await installServiceAction(agentId, key, {}, single.id)
                if (res.ok && res.result.status === 'needs_auth') {
                    setSetupTarget({ ...target, initialAuthTarget: pendingAuthTarget(res.result) })
                    return
                }
                await load()
                return
            }
            setSetupTarget(target)
        },
        [agentId, load, installed, browseServices, searchResults],
    )

    // Clear the stored sign-in, then hand over to onInstall: the entry now reads needs_auth, so
    // it lands straight on Connect without recompiling anything. A paid app still bound to an
    // account stays active, so its picker is opened explicitly.
    const onReconnect = useCallback(
        async (key: string) => {
            setError(null)
            setReconnecting(key)
            const res = await resetServiceConnectionAction(agentId, key)
            setReconnecting(null)
            if (!res.ok) {
                setError(errorText(res))
                return
            }
            await onInstall(key, res.result.mode === 'auth' && res.result.app ? { app: res.result.app } : undefined)
            await load()
        },
        [agentId, onInstall, load, errorText],
    )

    // Same shortcut as onInstall, except the install allocates a fresh account instead of
    // reopening the one the coworker already holds.
    const onAddAccount = useCallback(
        async (slug: string) => {
            const details = await getServiceDetailsAction(agentId, slug)
            if (!details) return
            // The accounts of a paid app share one connector: another one is ticked in its picker.
            if (details.authMethods.some(method => method.kind === 'app')) return onReconnect(slug)
            const icon = [...installed, ...browseServices, ...searchResults].find(s => s.slug === slug)?.icon ?? null
            const target: SetupTarget = { ...toSetupTarget(details, icon, []), key: undefined, newInstance: true, initialAuthTarget: undefined }
            setSwapError(null)
            const single = details.authMethods.length === 1 ? details.authMethods[0] : null
            if (single && single.inputs.length === 0) {
                const res = await installServiceAction(agentId, slug, {}, single.id, { newInstance: true })
                if (res.ok && res.result.status === 'needs_auth') {
                    setSetupTarget({ ...target, key: res.result.key, newInstance: false, initialAuthTarget: pendingAuthTarget(res.result) })
                    return
                }
                if (!res.ok) setError(errorText(res))
                await load()
                return
            }
            setSetupTarget(target)
        },
        [agentId, load, installed, browseServices, searchResults, errorText, onReconnect],
    )

    const onUninstall = useCallback(
        async (key: string) => {
            setError(null)
            const res = await uninstallServiceAction(agentId, key)
            if (!res.success) setError(errorText(res, t('uninstallFailed')))
            await load()
        },
        [agentId, load, t, errorText],
    )

    const afterCustomChange = useCallback(async () => {
        setCustomStep(null)
        refreshMcpServerStatuses(agentId)
        await load()
    }, [agentId, load])

    const onRemoveCustom = useCallback(
        async (name: string) => {
            setError(null)
            const res = await removeCustomMcpServerAction(agentId, name)
            if (!res.success) setError(errorText(res, t('removeServerFailed')))
            await afterCustomChange()
        },
        [agentId, afterCustomChange, t, errorText],
    )

    const onEditCustom = useCallback(
        async (name: string) => {
            setError(null)
            const server = (await readBootPartFor('agentDetail', agentId).catch(() => null))?.config.mcpServers?.find(s => s.name === name)
            if (server) setCustomStep({ kind: 'edit', server: server as EngineMcpServer })
            else setError(t('loadServerFailed'))
        },
        [agentId, t],
    )

    // An add-on is set on its own screen, where its accounts are ticked or a first one is connected.
    const install = (key: string) => {
        const app = appOfService(parseServiceRegistryKey(key).slug)
        if (app && source.addons?.some(item => item.slug === app)) return setAddon(app)
        return void onInstall(key)
    }

    const swapTo = async (alternative: ServiceAlternative) => {
        if (!setupTarget || swapping) return
        setSwapping(alternative.slug)
        setSwapError(null)
        const details = await getServiceDetailsAction(agentId, alternative.slug)
        setSwapping(null)
        if (!details || details.authMethods.length === 0) {
            setSwapError(t('alternativeLoadFailed', { name: alternative.name }))
            return
        }
        const current: ServiceAlternative = { slug: setupTarget.slug, name: setupTarget.name, category: setupTarget.category, icon: setupTarget.icon }
        setSetupTarget(toSetupTarget(details, alternative.icon, [current, ...setupTarget.alternatives.filter(a => a.slug !== alternative.slug)].slice(0, MAX_OFFERED_ALTERNATIVES)))
    }

    const tiles = useMemo(() => toTiles(installed, custom, customStatuses, coworkerVault.vault?.attached ?? []), [installed, custom, customStatuses, coworkerVault.vault])
    const addons = useMemo(() => addonsOf(source.addons ?? [], agentId), [source.addons, agentId])
    const vaultAvailable = useMemo(() => coworkerVault.vault?.available ?? [], [coworkerVault.vault])
    const taken = useMemo(() => takenSlugs(tiles, vaultAvailable), [tiles, vaultAvailable])
    // Results still on screen while a new query is typed belong to the previous one.
    const foundSlugs = useMemo(() => new Set(searchLoading ? [] : searchResults.map(s => s.slug)), [searchLoading, searchResults])
    const { resolved: catalogRows } = useCatalogServices([...new Set(installed.map(s => s.slug))])
    const vaultIconOf = useVaultIcons(coworkerVault.vault?.attached ?? [])

    const tileHandlers: TileHandlers = {
        onSignIn: tile => {
            // A paid app's accounts are picked, and a signed-out one is reconnected, in its account picker.
            if (tile.kind === 'app') void (tile.service.app ? onReconnect(tile.key) : onInstall(tile.key))
            // The sign-in window opens inside the click, before anything is fetched, or the browser blocks it.
            if (tile.kind === 'mcp') setCustomStep({ kind: 'connect', server: tile.server, popup: openPendingSignInPopup(customMcpSignIn(tile.server)) })
            // A server of the Vault is signed in there, once for every coworker that has it.
            if (tile.kind === 'vault') useWorkspaceSettingsStore.getState().openVault(tile.item.id)
        },
        onCopySignInLink: (tile, link) => {
            if (tile.kind === 'mcp') setCustomStep({ kind: 'connect', server: tile.server, popup: null, link })
        },
        onReconnect: tile => void onReconnect(tile.key),
        onEdit: tile => {
            if (tile.kind === 'mcp') void onEditCustom(tile.server.name)
        },
        onAddAccount: slug => void onAddAccount(slug),
        onRemove: tile => {
            if (tile.kind === 'mcp') {
                setConfirm({ title: tMcp('removeTitle', { name: tile.name }), description: tMcp('removeDescription'), label: tMcp('removeConfirm'), onConfirm: () => onRemoveCustom(tile.server.name) })
            } else if (tile.kind === 'vault') {
                setConfirm({ title: t('vaultRemoveConfirm', { name: tile.name }), description: t('vaultRemoveDescription'), label: t('vaultRemoveAction'), onConfirm: () => coworkerVault.change(tile.item, false) })
            } else if (tile.service.vault) {
                // Lent by the Vault: removing it only detaches this coworker.
                setConfirm({ title: t('vaultRemoveConfirm', { name: tile.account ? `${tile.name} · ${tile.account}` : tile.name }), description: t('vaultRemoveDescription'), label: t('vaultRemoveAction'), onConfirm: () => onUninstall(tile.key) })
            } else {
                setConfirm({
                    title: tile.account ? t('uninstallLabeledConfirm', { name: tile.name, label: tile.account }) : t('uninstallConfirm', { name: tile.name }),
                    description: t('uninstallDescription'),
                    label: t('uninstallAction'),
                    onConfirm: () => onUninstall(tile.key),
                })
            }
        },
    }

    const iconOf = (tile: AppTile) => {
        if (tile.kind === 'app') return <Icon {...serviceIconProps(tile.service.icon, tile.service.category)} size="sm" />
        if (tile.kind === 'vault') return vaultIconOf(tile.item)
        return tile.server.icon ? <Icon {...serviceIconProps(tile.server.icon, 'custom')} size="sm" /> : <Icon icon={ServerIcon} size="sm" />
    }
    // A paid app takes its other accounts in its own picker (its Account item), never as a new install.
    const canAddAccount = (tile: AppTile) => {
        const row = tile.kind === 'app' ? catalogRows.get(tile.slug ?? '') : undefined
        return !!row?.multiInstance && !row.paidApp
    }
    const isBusy = (tile: AppTile) => (tile.kind === 'vault' ? coworkerVault.busy === tile.item.id : reconnecting === tile.key)

    if (addon && source.addons) {
        return (
            <PanelSteps stepKey={`addon:${addon}`} depth={1}>
                <CoworkerAddonScreen source={source} slug={addon} coworker={{ id: agentId, name: agentName }} onBack={() => setAddon(null)} />
            </PanelSteps>
        )
    }

    const signInUrl = customStep?.kind === 'connect' ? customStep.server.signInUrl : null
    if (customStep?.kind === 'connect' && signInUrl) {
        const { server, popup, link } = customStep
        return (
            <PanelSteps stepKey={`connect:${server.name}`} depth={1}>
                <PanelEditorShell>
                    <PanelEditorHeader title={server.displayName} onBack={() => setCustomStep(null)} />
                    <PanelEditorBody>
                        <p className="text-xs text-muted-foreground">{t('signInHint', { host: server.host ?? server.displayName })}</p>
                        <McpOAuthAuthorize url={signInUrl} agentId={agentId} serverName={server.name} service={customMcpSignIn(server)} autoStart pendingPopup={popup} pendingLink={link} askCoworker={askCoworker} onAuthorized={afterCustomChange} />
                    </PanelEditorBody>
                </PanelEditorShell>
            </PanelSteps>
        )
    }

    if (customStep?.kind === 'edit') {
        const current = customStep.server
        return (
            <PanelSteps stepKey={`edit:${current.name}`} depth={1}>
                <McpServerEditor
                    agentId={agentId}
                    server={current}
                    onSave={([server]) => patchAgentMcpServersAction(agentId, { remove: current.name !== server.name ? [current.name] : [], upsert: [server] })}
                    onDelete={() => removeCustomMcpServerAction(agentId, current.name)}
                    onDone={afterCustomChange}
                    onBack={() => setCustomStep(null)}
                />
            </PanelSteps>
        )
    }

    if (setupTarget) {
        // An app the agent already runs would only be offered to be set up a second time.
        const alternatives = setupTarget.alternatives.filter(a => !installed.some(s => s.slug === a.slug && s.status === 'active'))
        // Two accounts of one app never share a form's state.
        const setupKey = setupTarget.key ?? `${setupTarget.slug}:new`
        return (
            <PanelSteps stepKey={`setup:${setupKey}`} depth={1}>
                <PanelEditorShell>
                    <PanelEditorHeader
                        title={setupTarget.name}
                        onBack={() => {
                            // A key the app refused leaves the app to configure: the list has changed.
                            setSetupTest(null)
                            setSetupTarget(null)
                            void load()
                        }}
                    >
                        {setupTest && <ConnectionTestBadge state={setupTest} />}
                    </PanelEditorHeader>
                    <PanelEditorBody>
                        {setupTarget.needsTeamActivation ? (
                            <TeamActivationRow name={setupTarget.name} />
                        ) : (
                            <ServiceConfigForm
                                key={setupKey}
                                agentId={agentId}
                                slug={setupTarget.slug}
                                instanceKey={setupTarget.key}
                                newInstance={setupTarget.newInstance}
                                name={setupTarget.name}
                                icon={setupTarget.icon}
                                authMethods={setupTarget.authMethods}
                                initialMethodId={setupTarget.initialMethodId}
                                initialAuthTarget={setupTarget.initialAuthTarget}
                                askCoworker={askCoworker}
                                onTestChange={setSetupTest}
                                onInstalled={async () => {
                                    setSetupTest(null)
                                    setSetupTarget(null)
                                    await load()
                                }}
                            />
                        )}
                        <ServiceAlternatives alternatives={alternatives} swapping={swapping} error={swapError} onPick={swapTo} />
                    </PanelEditorBody>
                </PanelEditorShell>
            </PanelSteps>
        )
    }

    const shownAddons = addons.filter(item => addonMatches(query, item, foundSlugs))
    const groups = groupTiles(tiles.filter(tile => !addons.some(item => isTileOf(item, tile)) && tileMatches(query, tile, foundSlugs)))
    const shownVault = vaultAvailable.filter(item => vaultEntryMatches(query, item, foundSlugs))
    const catalog = (isSearchActive ? searchResults : browseServices).filter(s => !taken.has(s.slug))
    const library = catalog.filter(s => passesCatalogFilters(filters, { thirdParty: s.thirdParty, premium: isPremiumApp(s) }))
    const filteredOut = library.length === 0 && catalog.length > 0 && !searchLoading && (isSearchActive || !browseHasMore)
    const catalogError = isSearchActive ? !searchLoading && searchError : browseError
    const addonsError = !source.addons && source.refusal ? new RefusalError(source.refusal) : null
    const nothing = isSearchActive && !searchLoading && !catalogError && !addonsError && !filteredOut && shownAddons.length + groups.length + shownVault.length + library.length === 0
    const showRequest = !filteredOut && !catalogError && (isSearchActive ? !searchLoading && library.length === 0 : !browseHasMore)
    const unlisted = !!loadError && !listed
    const initialLoading = loading || (!unlisted && !isSearchActive && browseServices.length === 0 && browseHasMore && !browseError)
    const panelError = loadError ?? coworkerVault.error ?? addonsError
    const readAgain = () => {
        void load()
        if (addonsError) source.reload()
    }

    return (
        <PanelSteps stepKey="list" depth={0}>
            <div className="flex h-full flex-col">
                <div className="border-b border-border p-3">
                    <CatalogSearchBar filters={filters} onFilters={setFilters} premium={premiumOffered}>
                        <Input value={query} placeholder={t('searchPlaceholder')} className="h-8 text-sm" onChange={e => setQuery(e.target.value)} />
                    </CatalogSearchBar>
                </div>
                <PanelScroller className="space-y-5">
                    {error && <p className="text-xs text-destructive">{error}</p>}
                    {initialLoading ? (
                        <TileSkeletons />
                    ) : unlisted ? (
                        <ReadError error={loadError} onRetry={readAgain} />
                    ) : (
                        <>
                            {panelError ? <ReadError error={panelError} onRetry={readAgain} /> : null}
                            {nothing && <p className="py-8 text-center text-xs text-muted-foreground">{t('noMatch', { query: query.trim() })}</p>}
                            {shownAddons.length > 0 && (
                                <section>
                                    <AppsHeading title={t('addons')} count={shownAddons.length} />
                                    <div className={TILE_GRID}>
                                        {shownAddons.map(item => (
                                            <AddonTile key={item.slug} addon={item} coworkerId={agentId} onOpen={() => setAddon(item.slug)} />
                                        ))}
                                    </div>
                                </section>
                            )}
                            {groups.length > 0 && (
                                <section>
                                    <AppsHeading title={t('installed')} count={groups.length} />
                                    <div className={TILE_GRID}>
                                        {groups.map(group => (
                                            <AppTileCard
                                                key={group[0].key}
                                                tiles={group}
                                                icon={iconOf(group[0])}
                                                canAddAccount={canAddAccount(group[0])}
                                                busy={group.some(isBusy)}
                                                readOnlyReason={manageReason}
                                                handlers={tileHandlers}
                                            />
                                        ))}
                                    </div>
                                </section>
                            )}
                            <CoworkerVaultAvailable items={shownVault} canAttach={!!coworkerVault.vault?.canAttach} busy={coworkerVault.busy} change={coworkerVault.change} disabledReason={manageReason} />
                            {searchLoading ? (
                                <SkeletonPanelRows rows={6} leading className="p-0" />
                            ) : filteredOut ? (
                                <FilteredOutNotice count={catalog.length} onClear={() => setFilters(NO_CATALOG_FILTERS)} />
                            ) : (
                                library.length > 0 && (
                                    <section>
                                        <AppsHeading title={t('library')} count={isSearchActive || !browseHasMore ? library.length : undefined} hint={t('libraryHint')} />
                                        <ServiceList services={library} onInstall={install} disabledReason={manageReason} />
                                    </section>
                                )
                            )}
                            {catalogError ? <ReadError error={catalogError} onRetry={isSearchActive ? retrySearch : retryBrowse} /> : null}
                            {!isSearchActive && (
                                <>
                                    <div ref={sentinelRef} className="h-px" />
                                    {browseLoading && (
                                        <div className="flex justify-center py-2">
                                            <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
                                        </div>
                                    )}
                                </>
                            )}
                            {showRequest && (
                                <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border py-6 text-center">
                                    <p className="text-xs text-muted-foreground">{t('requestHint')}</p>
                                    <RequestConnectorDialog agentId={agentId}>
                                        <Button size="sm" variant="outline">
                                            {t('requestApp')}
                                        </Button>
                                    </RequestConnectorDialog>
                                </div>
                            )}
                        </>
                    )}
                </PanelScroller>
            </div>
            {confirm && (
                <ConfirmDialog
                    open
                    onOpenChange={open => !open && setConfirm(null)}
                    title={confirm.title}
                    description={confirm.description}
                    confirmLabel={confirm.label}
                    onConfirm={() => {
                        const { onConfirm } = confirm
                        setConfirm(null)
                        void onConfirm()
                    }}
                />
            )}
        </PanelSteps>
    )
}
