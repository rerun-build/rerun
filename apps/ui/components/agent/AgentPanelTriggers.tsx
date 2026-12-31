'use client'

import { listTriggerRunsAction, updateTriggerAction } from '@/app/api/_actions/agent-routines.actions'
import { adoptRunSession, RunHistoryList } from '@/components/agent/AgentRunHistory'
import { TaskOutcomeFooter } from '@/components/agent/TaskOutcomeFooter'
import { MessagesTriggerEditor } from '@/components/agent/messages-trigger/MessagesTriggerEditor'
import { MessagesTriggerRows } from '@/components/agent/messages-trigger/MessagesTriggerRow'
import { TriggerEditor } from '@/components/agent/TriggerEditor'
import { addonsOf, addonsWaking, type AddonSlug } from '@/components/addons/addon'
import { RowChevron } from '@/components/addons/AddonConnection'
import { CoworkerAddonScreen } from '@/components/addons/CoworkerAddonScreen'
import { AddonEventPicker, CoworkerAddonTriggers, NewTriggerMenu } from '@/components/addons/CoworkerAddonTriggers'
import { useAddons } from '@/components/addons/useAddons'
import { useActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { usePanelFocusRequest } from '@/hooks/usePanelFocusRequest'
import { EmptyState } from '@/components/ui/empty-state'
import { ReadError } from '@/components/ui/read-error'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { PanelEditorBody, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelList, PanelListHeader, PanelScroller, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { PanelSteps } from '@/components/ui/panel-steps'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { Badge } from '@rerun/ui/primitives'
import { readBootPart, readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineRun, EngineTrigger } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'
import { FileTextIcon, MessageSquareIcon, PauseIcon, WebhookIcon } from '@/lib/icons'
import { outcomeKey, type TaskOutcome } from '@/lib/schedules/outcomes'
import { useTranslations } from 'next-intl'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

type AgentPanelTriggersProps = {
    agentId: string
    agentName: string
    onOpenSession: (sessionId: string, title: string, runId: string | null) => void
    focusSlug?: string | null
    onFocusConsumed?: () => void
}

// `addon`: the add-on a trigger was opened from, where its screens lead back.
type View = { mode: 'list' } | { mode: 'create' | 'message' | 'pick' } | { mode: 'addon'; addon: AddonSlug } | { mode: 'edit' | 'runs'; slug: string; addon?: AddonSlug }

const LIST: View = { mode: 'list' }

function stepOf(view: View): { stepKey: string; depth: number } {
    if (view.mode === 'edit' || view.mode === 'runs') return { stepKey: `${view.mode}:${view.slug}`, depth: view.mode === 'edit' ? 3 : 4 }
    if (view.mode === 'addon') return { stepKey: `addon:${view.addon}`, depth: 2 }
    return { stepKey: view.mode, depth: view.mode === 'list' ? 0 : 1 }
}

export function AgentPanelTriggers({ agentId, agentName, onOpenSession, focusSlug, onFocusConsumed }: AgentPanelTriggersProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.agentPanelTriggers')
    const tAddons = useTranslations('addons')
    const tMessages = useTranslations('agent.messagesTrigger')
    const errorText = useErrorText()
    const { data: triggers, error, retry, update } = useActionRead(agentId, () => readBootPartFor('agentTriggers', agentId))
    // How its last runs ended only adds to a row: without it, the row shows as it is.
    const { data: outcomes, retry: reloadOutcomes } = useActionRead(agentId, () => readBootPartFor('agentOutcomes', agentId))
    // The Macs whose messages can start it only add to the list: it shows without waiting for them.
    const { data: linked, loading: readingMacs, retry: reloadMacs } = useActionRead('linkedMacs', () => readBootPart('linkedMacs'))
    const [view, setView] = useState<View>(LIST)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    usePanelFocusRequest(focusSlug, onFocusConsumed, slug => setView({ mode: 'edit', slug }))

    const reload = useCallback(() => {
        retry()
        reloadOutcomes()
        reloadMacs()
    }, [retry, reloadOutcomes, reloadMacs])
    // An event switched on or off makes or pauses the trigger behind it.
    const source = useAddons({ onSaved: reload })

    const backToList = () => {
        setView(LIST)
        reload()
    }
    const addons = source.addons ?? []
    const webhooks = triggers?.filter(trigger => !trigger.managedBy && !trigger.messages) ?? []
    const messages = triggers?.flatMap(trigger => (trigger.messages ? [{ id: trigger.slug, names: trigger.messages.chats?.map(chat => chat.name) ?? null, mac: macName(trigger.messages.computerId), enabled: trigger.enabled }] : [])) ?? []

    function macName(computerId: string): string | undefined {
        if (!linked?.open) return undefined
        return linked.macs.find(mac => mac.id === computerId)?.name ?? (readingMacs ? undefined : tMessages('unlinkedMac'))
    }

    const switchMessages = async (slug: string, enabled: boolean) => {
        const set = (value: boolean) => update(current => current.map(trigger => (trigger.slug === slug ? { ...trigger, enabled: value } : trigger)))
        set(enabled)
        const result = await updateTriggerAction(agentId, slug, { enabled }).catch((): SuccessResult => ({ success: false }))
        if (result.success) return
        set(!enabled)
        toast.error(errorText(result))
    }

    const screen = () => {
        if (view.mode === 'create') return <TriggerEditor agentId={agentId} onDone={backToList} onBack={() => setView(LIST)} />

        if (view.mode === 'message') return <MessagesTriggerEditor agentId={agentId} onDone={backToList} onBack={() => setView(LIST)} />

        if (view.mode === 'pick')
            return (
                <PanelEditorShell>
                    <PanelEditorHeader title={tAddons('triggers.newAddon')} onBack={() => setView(LIST)} />
                    <PanelEditorBody>
                        <AddonEventPicker addons={addons} coworkerId={agentId} onOpen={addon => setView({ mode: 'addon', addon })} />
                    </PanelEditorBody>
                </PanelEditorShell>
            )

        if (view.mode === 'addon')
            return (
                <CoworkerAddonScreen source={source} slug={view.addon} coworker={{ id: agentId, name: agentName }} onBack={() => setView(LIST)}>
                    <AddonInstructions triggers={triggers?.filter(trigger => trigger.managedBy === view.addon && trigger.enabled) ?? []} outcomes={outcomes} onOpen={slug => setView({ mode: 'edit', slug, addon: view.addon })} />
                </CoworkerAddonScreen>
            )

        if (view.mode === 'edit') {
            const { slug, addon } = view
            const leave = () => setView(addon ? { mode: 'addon', addon } : LIST)
            const steps = {
                onDone: () => {
                    leave()
                    reload()
                },
                onBack: leave,
                onShowHistory: () => setView({ mode: 'runs', slug, addon }),
            }
            // Opened from a notification or a run before the list is read: what kind it is decides its screen.
            if (!triggers && !error) return <SkeletonPanelRows rows={5} lines={3} />
            const messageTrigger = triggers?.find(trigger => trigger.slug === slug && trigger.messages)
            return messageTrigger ? <MessagesTriggerEditor agentId={agentId} trigger={messageTrigger} {...steps} /> : <TriggerEditor agentId={agentId} slug={slug} {...steps} />
        }

        if (view.mode === 'runs') return <TriggerRuns agentId={agentId} trigger={triggers?.find(trigger => trigger.slug === view.slug)} slug={view.slug} onBack={() => setView({ ...view, mode: 'edit' })} onOpenSession={onOpenSession} />

        const unread = source.addons ? null : source.refusal
        if (!triggers && error) {
            const readAgain = () => {
                reload()
                if (unread) source.reload()
            }
            return <ReadError className="m-3 w-auto" error={error} onRetry={readAgain} />
        }
        if (!triggers || (!source.addons && !unread)) return <SkeletonPanelRows rows={5} lines={3} badge />

        const newButton = <NewTriggerMenu onWebhook={() => setView({ mode: 'create' })} onMessage={linked?.open ? () => setView({ mode: 'message' }) : undefined} onAddon={addonsWaking(addons, agentId).length > 0 ? () => setView({ mode: 'pick' }) : undefined} disabledReason={canManage ? undefined : boxManageReason} />
        const woken = addonsWaking(addonsOf(addons, agentId), agentId).length > 0

        return (
            <div className="flex h-full flex-col">
                <PanelListHeader className="justify-end">{newButton}</PanelListHeader>
                {!woken && !unread && webhooks.length === 0 && messages.length === 0 ? (
                    <EmptyState icon={WebhookIcon} title={t('emptyTitle')} description={t('emptyDescription')} action={newButton} />
                ) : (
                    <PanelScroller className="space-y-6">
                        {unread && <ReadError error={new RefusalError(unread)} onRetry={source.reload} />}
                        {woken && <CoworkerAddonTriggers addons={addons} coworkerId={agentId} onOpen={addon => setView({ mode: 'addon', addon })} onChange={source.onChange} />}
                        {messages.length > 0 && <MessagesTriggerRows items={messages} onOpen={slug => setView({ mode: 'edit', slug })} onEnabled={(slug, enabled) => void switchMessages(slug, enabled)} disabledReason={canManage ? undefined : boxManageReason} />}
                        {webhooks.length > 0 && (
                            <PanelSection label={tAddons('triggers.webhooks')}>
                                <PanelList>
                                    {webhooks.map(trigger => (
                                        <PanelRow
                                            key={trigger.slug}
                                            onClick={() => setView({ mode: 'edit', slug: trigger.slug })}
                                            title={trigger.name}
                                            description={t('summary', { methods: trigger.methods.join('/'), count: trigger.fireCount })}
                                            footer={<TaskOutcomeFooter outcome={outcomes?.[outcomeKey('trigger', trigger.slug)]} lastStartedAt={trigger.lastFiredAt} />}
                                            meta={
                                                !trigger.enabled && (
                                                    <Badge size="xs" tone="neutral" glow={false} leading={<PauseIcon className="size-3" />}>
                                                        {t('paused')}
                                                    </Badge>
                                                )
                                            }
                                        />
                                    ))}
                                </PanelList>
                            </PanelSection>
                        )}
                    </PanelScroller>
                )}
            </div>
        )
    }

    return <PanelSteps {...stepOf(view)}>{screen()}</PanelSteps>
}

// What the coworker does once one of the add-on's events wakes it, and how it last went: a line per account.
function AddonInstructions({ triggers, outcomes, onOpen }: { triggers: EngineTrigger[]; outcomes?: Record<string, TaskOutcome>; onOpen: (slug: string) => void }) {
    const t = useTranslations('addons')
    if (triggers.length === 0) return null
    return (
        <PanelList>
            {triggers.map(trigger => (
                <PanelRow
                    key={trigger.slug}
                    icon={FileTextIcon}
                    onClick={() => onOpen(trigger.slug)}
                    title={t('triggers.instructions')}
                    description={triggers.length > 1 ? trigger.name : undefined}
                    footer={<TaskOutcomeFooter outcome={outcomes?.[outcomeKey('trigger', trigger.slug)]} lastStartedAt={trigger.lastFiredAt} />}
                    actions={<RowChevron />}
                />
            ))}
        </PanelList>
    )
}

function TriggerRuns({ agentId, trigger, slug, onBack, onOpenSession }: { agentId: string; trigger?: EngineTrigger; slug: string; onBack: () => void; onOpenSession: (sessionId: string, title: string, runId: string | null) => void }) {
    const t = useTranslations('agent.agentPanelTriggers')
    const tMessages = useTranslations('agent.messagesTrigger')
    const loadRuns = useCallback(() => listTriggerRunsAction(agentId, slug), [agentId, slug])
    const title = trigger?.name ?? slug
    const openRun = useCallback(async (run: EngineRun) => {
        const sessionId = await adoptRunSession(agentId, run.sessionId, title)
        onOpenSession(sessionId, title, run.status === 'running' ? run.id : null)
    }, [agentId, title, onOpenSession])
    return <RunHistoryList title={title} loadRuns={loadRuns} emptyIcon={trigger?.messages ? MessageSquareIcon : WebhookIcon} emptyLabel={trigger?.messages ? tMessages('noRuns') : t('neverCalled')} onBack={onBack} onSelectRun={openRun} />
}
