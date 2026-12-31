'use client'

import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { patchAgentMcpServersAction } from '@/app/api/_actions/agent.actions'
import { addVaultMcpAction } from '@/app/api/_actions/vault.actions'
import type { AddVaultMcpInput } from '@/lib/vault/types'
import { McpOAuthAuthorize } from '@/components/agent/McpOAuthAuthorize'
import { McpServerEditor } from '@/components/agent/McpServerEditor'
import { useMentionComputers } from '@/components/computers/useMentionComputers'
import { CustomMcpRow } from '@/components/services/CustomMcpRow'
import { useCoworkerVault, useVaultIcons } from '@/components/vault/CoworkerVaultSection'
import type { SignInStart } from '@/components/services/connect-link/connect-link'
import { openPendingSignInPopup } from '@/components/services/sign-in-popup'
import { useAskCoworkerInBrowser } from '@/components/services/useAskCoworkerInBrowser'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { invalidateConnectorServices, useConnectorServices } from '@/hooks/useConnectorServices'
import { refreshMcpServerStatuses, useMcpServerStatuses } from '@/hooks/useMcpServerStatuses'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineMcpServer } from '@/lib/engine/types'
import { customMcpSignIn } from '@/lib/services/custom-mcp'
import type { CustomMcpServer } from '@/lib/services/types'
import { serviceIconProps } from '@/lib/services/icons'
import { BlocksIcon, LockKeyholeIcon, PlugIcon, PlusIcon } from '@/lib/icons'
import { Badge } from '@rerun/ui/primitives'
import type { McpServer } from '@rerun/contracts'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelEditorBody, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelList, PanelListHeader, PanelScroller } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useState } from 'react'

type AgentPanelMcpProps = {
    agentId: string
}

type View = { mode: 'list' } | { mode: 'create' } | { mode: 'edit'; index: number; readOnly: boolean } | ({ mode: 'connect'; server: CustomMcpServer } & SignInStart)

// A server of the Vault may leave its transport out: the engine reads it from the address.
function serverSummary(s: Pick<McpServer, 'transport' | 'url' | 'command' | 'args'>): string {
    if (s.transport === 'sse' || s.transport === 'http') return `${s.transport} · ${s.url ?? '—'}`
    if (s.url) return s.url
    return `stdio · ${[s.command, ...(s.args ?? [])].filter(Boolean).join(' ') || '—'}`
}

export function AgentPanelMcp({ agentId }: AgentPanelMcpProps) {
    const boxManageReason = useAgentPermissionReason('apps.connect', agentId)
    const t = useTranslations('agent.agentPanelMcp')
    const tApps = useTranslations('agent.agentPanelServices')
    const [servers, setServers] = useState<EngineMcpServer[]>([])
    // The connector store already joins every server name to the app or custom entry that owns it.
    const { map: connectors, custom, loaded: connectorsLoaded } = useConnectorServices(agentId)
    const { statuses, loading: statusesLoading } = useMcpServerStatuses(agentId)
    const [loading, setLoading] = useState(true)
    const [readError, setReadError] = useState<unknown>(null)
    const [view, setView] = useState<View>({ mode: 'list' })
    const askCoworker = useAskCoworkerInBrowser(view.mode === 'connect' ? view.server.displayName : '', { id: agentId })
    const [error, setError] = useState<string | null>(null)
    const errorText = useErrorText()
    const canManage = useCanOnAgent('apps.connect', agentId)
    const { computers } = useMentionComputers()
    // A stdio server started on a linked computer says which one, by the handle the chat names it with.
    const summaryOf = (server: EngineMcpServer) => {
        const computer = server.runsOn ? computers?.find(candidate => candidate.id === server.runsOn) : undefined
        return computer ? t('summaryOnComputer', { command: serverSummary(server), computer: `#${computer.handle}` }) : serverSummary(server)
    }

    const tAddMcp = useTranslations('vault.addMcp')

    const load = useCallback(async () => {
        setLoading(true)
        invalidateConnectorServices(agentId)
        try {
            const detail = await readBootPartFor('agentDetail', agentId)
            if (!detail) throw new Error('The engine did not answer')
            setServers((detail.config.mcpServers ?? []) as EngineMcpServer[])
            setReadError(null)
        } catch (err) {
            setReadError(err)
        }
        setLoading(false)
    }, [agentId])

    useEffect(() => {
        load()
    }, [load])

    const { vault, loaded: vaultLoaded, error: vaultError, reload: reloadVault } = useCoworkerVault(agentId, 0, load, setError)
    const vaultServers = useMemo(() => (vault?.attached ?? []).filter(item => item.kind === 'mcp'), [vault])
    const vaultIconOf = useVaultIcons(vaultServers)

    // A new server is lent by the Vault, so another coworker gets it later without typing it again. One
    // that waits on a browser sign-in opens its entry, where it is signed in once for every coworker.
    // `added`: the servers kept before one failed, which the editor takes out of a retry.
    const saveToVault = useCallback(
        async (inputs: AddVaultMcpInput[]): Promise<{ success: boolean; added: number } & Refusal> => {
            const added: string[] = []
            let signInFirst: string | null = null
            let failure: (Refusal & { success: false }) | null = null
            for (const input of inputs) {
                const res = await addVaultMcpAction({ ...input, agentIds: [agentId] })
                if (!res.ok) {
                    const reason = errorText(res)
                    failure = { success: false, error: added.length === 0 ? reason : tAddMcp('partlyAdded', { count: added.length, reason }), ...(added.length === 0 ? { code: res.code, params: res.params } : {}) }
                    break
                }
                added.push(res.result.item.id)
                if (!signInFirst && res.result.item.status === 'needs_auth') signInFirst = res.result.item.id
            }
            if (added.length > 0) {
                invalidateConnectorServices(agentId)
                refreshMcpServerStatuses(agentId)
                // Read before the editor closes, so the list it goes back to already holds the new rows.
                await reloadVault()
            }
            if (signInFirst) useWorkspaceSettingsStore.getState().openVault(signInFirst)
            return { ...(failure ?? { success: true }), added: added.length }
        },
        [agentId, errorText, tAddMcp, reloadVault],
    )
    const vaultSave = useMemo(() => (vault?.canAttach ? { taken: new Set(servers.map(server => server.name)), save: saveToVault } : undefined), [vault, servers, saveToVault])

    // Mutate by delta: the engine merges by name under a per-agent lock, so a stale local
    // list can never clobber servers added elsewhere (other tabs, installs, the agent itself).
    const mutate = useCallback(async (body: { upsert?: EngineMcpServer[]; remove?: string[] }): Promise<{ success: boolean } & Refusal> => {
        const result = await patchAgentMcpServersAction(agentId, body)
        if (result.success && result.detail) {
            setError(null)
            setServers((result.detail.config.mcpServers ?? []) as EngineMcpServer[])
            invalidateConnectorServices(agentId)
            refreshMcpServerStatuses(agentId)
        }
        return result
    }, [agentId])

    const removeServer = async (name: string) => {
        setError(null)
        const result = await mutate({ remove: [name] })
        if (!result.success) setError(errorText(result, tApps('removeServerFailed')))
    }

    const stepKey = view.mode === 'edit' ? `edit:${view.index}` : view.mode === 'connect' ? `connect:${view.server.name}` : view.mode
    const stepDepth = view.mode === 'list' ? 0 : 1

    if (view.mode === 'create') {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <McpServerEditor agentId={agentId} onSave={async servers => mutate({ upsert: servers })} vault={vaultSave} onDone={() => setView({ mode: 'list' })} onBack={() => setView({ mode: 'list' })} />
            </PanelSteps>
        )
    }

    if (view.mode === 'connect' && view.server.signInUrl) {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <PanelEditorShell>
                    <PanelEditorHeader title={view.server.displayName} onBack={() => setView({ mode: 'list' })} />
                    <PanelEditorBody>
                        <p className="text-xs text-muted-foreground">{tApps('signInHint', { host: view.server.host ?? view.server.displayName })}</p>
                        <McpOAuthAuthorize
                            url={view.server.signInUrl}
                            agentId={agentId}
                            serverName={view.server.name}
                            service={customMcpSignIn(view.server)}
                            autoStart
                            pendingPopup={view.popup}
                            pendingLink={view.link}
                            askCoworker={askCoworker}
                            onAuthorized={() => {
                                refreshMcpServerStatuses(agentId)
                                setView({ mode: 'list' })
                            }}
                        />
                    </PanelEditorBody>
                </PanelEditorShell>
            </PanelSteps>
        )
    }

    if (view.mode === 'edit') {
        const current = servers[view.index]
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <McpServerEditor
                    agentId={agentId}
                    server={current}
                    readOnly={view.readOnly}
                    onSave={async ([server]) => mutate({ remove: current.name !== server.name ? [current.name] : [], upsert: [server] })}
                    onDelete={async () => mutate({ remove: [current.name] })}
                    onDone={() => setView({ mode: 'list' })}
                    onBack={() => setView({ mode: 'list' })}
                />
            </PanelSteps>
        )
    }

    if (loading || !connectorsLoaded || !vaultLoaded) {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <SkeletonPanelRows rows={5} />
            </PanelSteps>
        )
    }

    if (readError) {
        const retry = () => {
            void load()
            void reloadVault()
        }
        return <ReadError className="m-3 w-auto" title={t('unreachableTitle')} description={t('unreachableDescription')} error={readError} onRetry={retry} />
    }

    const newButton = (
        <TooltipDisabledReason reason={canManage ? undefined : boxManageReason}>
            <Button size="sm" variant="outline" disabled={!canManage} onClick={() => setView({ mode: 'create' })}>
                <PlusIcon className="size-3.5 me-1" /> {t('new')}
            </Button>
        </TooltipDisabledReason>
    )

    return (
        <PanelSteps stepKey={stepKey} depth={stepDepth}>
            <div className="flex flex-col h-full">
                <PanelListHeader countLabel={t('count', { count: servers.length + vaultServers.length })}>
                    {newButton}
                </PanelListHeader>

                {vaultError ? <ReadError className="mx-3 mb-3 w-auto" error={vaultError} onRetry={() => void reloadVault()} /> : null}
                {servers.length + vaultServers.length === 0 ? (
                    vaultError ? null : (
                    <EmptyState
                        icon={PlugIcon}
                        title={t('emptyTitle')}
                        description={t('emptyDescription')}
                        action={newButton}
                    />
                    )
                ) : (
                    <PanelScroller className="space-y-2">
                        {error && <p className="text-xs text-destructive">{error}</p>}
                        <PanelList>
                            {servers.map((s, i) => {
                                const owner = connectors.get(s.name)
                                const fromApp = !!owner && !owner.custom
                                const customServer = fromApp ? undefined : custom.find(c => c.name === s.name)
                                if (customServer) {
                                    return (
                                        <CustomMcpRow
                                            key={`${s.name}-${i}`}
                                            server={customServer}
                                            status={statuses.get(s.name)}
                                            statusLoading={statusesLoading}
                                            description={summaryOf(s)}
                                            onConnect={() => setView({ mode: 'connect', server: customServer, popup: openPendingSignInPopup(customMcpSignIn(customServer)) })}
                                            onCopyLink={link => setView({ mode: 'connect', server: customServer, popup: null, link })}
                                            onEdit={() => setView({ mode: 'edit', index: i, readOnly: false })}
                                            onRemove={() => void removeServer(s.name)}
                                            disabledReason={canManage ? undefined : boxManageReason}
                                        />
                                    )
                                }
                                return (
                                    <PanelRow
                                        key={`${s.name}-${i}`}
                                        leading={<Icon {...(owner ? serviceIconProps(owner.icon, owner.category) : { icon: PlugIcon })} size="md" />}
                                        onClick={() => setView({ mode: 'edit', index: i, readOnly: fromApp })}
                                        title={s.name}
                                        description={summaryOf(s)}
                                        meta={
                                            fromApp ? (
                                                <Badge size="xs" tone="neutral" glow={false} leading={<BlocksIcon className="size-2.5" />}>
                                                    {t('appBadge')}
                                                </Badge>
                                            ) : undefined
                                        }
                                    />
                                )
                            })}
                            {vaultServers.map(item => (
                                <PanelRow
                                    key={item.id}
                                    leading={vaultIconOf(item)}
                                    onClick={() => useWorkspaceSettingsStore.getState().openVault(item.id)}
                                    title={item.name}
                                    description={item.mcpServers[0] ? serverSummary(item.mcpServers[0]) : undefined}
                                    meta={
                                        <Badge size="xs" tone="neutral" glow={false} leading={<LockKeyholeIcon className="size-2.5" />}>
                                            {tApps('vault')}
                                        </Badge>
                                    }
                                />
                            ))}
                        </PanelList>
                    </PanelScroller>
                )}
            </div>
        </PanelSteps>
    )
}
