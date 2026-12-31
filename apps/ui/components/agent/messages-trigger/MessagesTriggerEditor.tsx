'use client'

import { deleteTriggerAction } from '@/app/api/_actions/agent-routines.actions'
import { createMessagesTriggerAction, updateMessagesTriggerAction } from '@/app/api/_actions/messages-trigger.actions'
import { RunModelField, useRunModel } from '@/components/agent/RunModelField'
import { TaskNotifyField } from '@/components/agent/TaskNotifyField'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PanelDeleteButton, PanelEditorBody, PanelEditorFooter, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelList } from '@/components/ui/panel-list'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useErrorText } from '@/hooks/useErrorText'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { readBootPart, readBootPartFor } from '@/lib/boot/read-boot-part'
import type { LinkedMacs } from '@/lib/computers/types'
import type { EngineTrigger } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'
import { HistoryIcon, TriangleAlertIcon } from '@/lib/icons'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { chatsToOffer, isComplete, messagesOf, type MessagesMac, type MessagesTriggerDraft } from './messages-trigger'
import { MessagesTriggerList } from './MessagesTriggerList'
import { NoMac } from './MessagesTriggerParts'

// What keeps the Mac from being read is settled on the Mac itself: read again until it is.
const AGAIN_MS = 10_000

type MessagesTriggerEditorProps = { agentId: string; trigger?: EngineTrigger; onDone: () => void; onBack: () => void; onShowHistory?: () => void }

export function MessagesTriggerEditor({ agentId, trigger, onDone, onBack, onShowHistory }: MessagesTriggerEditorProps) {
    const t = useTranslations('agent.messagesTrigger')
    const tEditor = useTranslations('agent.triggerEditor')
    const { data: linked, error, retry } = useActionRead('linkedMacs', () => readBootPart('linkedMacs'))
    const noMac = !trigger && !!linked && !linked.macs.some(mac => mac.manageable)
    useVisibleInterval(retry, noMac ? AGAIN_MS : null)

    const screen = () => {
        if (!linked) return <PanelEditorBody>{error ? <ReadError error={error} onRetry={retry} /> : <SkeletonPanelRows rows={3} className="p-0" />}</PanelEditorBody>
        if (noMac) return <NoMac onLink={() => useWorkspaceSettingsStore.getState().openWorkspacePanel('computers')} />
        return <MessagesTriggerForm agentId={agentId} trigger={trigger} linked={linked} onDone={onDone} />
    }

    return (
        <PanelEditorShell>
            <PanelEditorHeader title={t('title')} onBack={onBack}>
                {onShowHistory && (
                    <Button size="sm" variant="ghost" onClick={onShowHistory}>
                        <HistoryIcon className="size-3.5 me-1" /> {tEditor('history')}
                    </Button>
                )}
            </PanelEditorHeader>
            {screen()}
        </PanelEditorShell>
    )
}

function MessagesTriggerForm({ agentId, trigger, linked, onDone }: { agentId: string; trigger?: EngineTrigger; linked: LinkedMacs; onDone: () => void }) {
    const t = useTranslations('agent.messagesTrigger')
    const tEditor = useTranslations('agent.triggerEditor')
    const errorText = useErrorText()
    const editReason = useAgentPermissionReason('coworkers.edit', agentId)
    const canEdit = useCanOnAgent('coworkers.edit', agentId)
    const { pick, setPick, availableGroups, providerFor, agentModel, smartRoutingAvailable } = useRunModel(agentId)

    const saved = trigger?.messages ?? null
    const mine = linked.macs.filter(mac => mac.manageable)
    const [draft, setDraft] = useState<MessagesTriggerDraft>(() => ({ macId: saved?.computerId ?? mine[0]?.id ?? '', chats: saved?.chats?.map(chat => chat.id) ?? null, prompt: trigger?.body ?? '' }))
    const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
    const [refused, setRefused] = useState<string | null>(null)

    useEffect(() => {
        if (trigger) setPick({ connectionId: trigger.connectionId ?? null, model: trigger.model, smartRoute: trigger.smartRoute })
    }, [trigger, setPick])

    const savedMac = linked.macs.find(mac => mac.id === saved?.computerId)
    const unlinked = linked.open && !!saved && !savedMac
    // Someone else's Mac: what the trigger does shows, its conversations are not this person's to read.
    const othersMac = !!savedMac && !savedMac.manageable
    const locked = !canEdit ? editReason : !linked.open ? errorText({ code: 'missingPermission' }) : othersMac ? errorText({ code: 'computersAdminOnly' }) : undefined

    const macs = [...(saved && !savedMac?.manageable ? [{ id: saved.computerId, name: savedMac?.name ?? t('unlinkedMac') }] : []), ...mine]
    const onLinkedMac = mine.some(mac => mac.id === draft.macId)
    const readable = !locked && !linked.engineTooOld && onLinkedMac
    const { data: listed, error, retry } = useActionRead(readable ? draft.macId : null, () => readBootPartFor('macChats', draft.macId))
    useVisibleInterval(retry, listed && listed.state !== 'ready' ? AGAIN_MS : null)

    const status = (): MessagesMac['status'] => {
        if (unlinked && draft.macId === saved.computerId) return 'unlinked'
        if (!readable) return 'ready'
        return listed?.state ?? (error ? 'failed' : 'loading')
    }
    const mac: MessagesMac = { id: draft.macId, name: macs.find(item => item.id === draft.macId)?.name ?? '', status: status() }
    const chats = chatsToOffer((draft.macId === saved?.computerId && saved.chats) || [], listed?.chats ?? [])

    const moved = draft.macId !== saved?.computerId
    const canSave = !locked && !linked.engineTooOld && isComplete(draft) && mac.status !== 'unlinked' && (!moved || mac.status === 'ready')

    const act = async (kind: 'save' | 'delete', run: () => Promise<SuccessResult>) => {
        setBusy(kind)
        setRefused(null)
        const result = await run().catch((): SuccessResult => ({ success: false }))
        setBusy(null)
        if (result.success) return onDone()
        setRefused(errorText(result, tEditor(kind === 'save' ? 'saveFailed' : 'deleteFailed')))
    }
    const save = () =>
        act('save', () => {
            const params = { messages: messagesOf(draft, chats), body: draft.prompt }
            if (!trigger) return createMessagesTriggerAction(agentId, params)
            return updateMessagesTriggerAction(agentId, trigger.slug, { ...params, connectionId: pick.connectionId, provider: providerFor(pick), model: pick.model, smartRouting: !!pick.smartRoute })
        })

    return (
        <>
            <PanelEditorBody>
                {refused && <p className="text-xs text-destructive">{refused}</p>}
                {linked.engineTooOld && (
                    <Alert variant="warning">
                        <TriangleAlertIcon />
                        <AlertDescription>{errorText({ code: 'messagesTriggerNeedsUpdate' })}</AlertDescription>
                    </Alert>
                )}
                {mac.status === 'failed' && <ReadError error={error} onRetry={retry} />}
                <MessagesTriggerList macs={macs} mac={mac} chats={chats} draft={draft} onChange={setDraft} disabled={!!locked} />
                {trigger && (
                    <>
                        <RunModelField id="messages-trigger-model" value={pick} onChange={setPick} availableGroups={availableGroups} agentModel={agentModel} disabled={!!locked} helperText={tEditor('modelHelper')} smartRoutingAvailable={smartRoutingAvailable} />
                        <PanelList>
                            <TaskNotifyField agentId={agentId} source="trigger" slug={trigger.slug} />
                        </PanelList>
                    </>
                )}
            </PanelEditorBody>
            <PanelEditorFooter>
                {trigger && (
                    <TooltipDisabledReason reason={canEdit ? undefined : editReason}>
                        <PanelDeleteButton
                            label={tEditor('delete')}
                            busy={busy === 'delete'}
                            disabled={!canEdit}
                            onClick={() => void act('delete', () => deleteTriggerAction(agentId, trigger.slug))}
                            confirmTitle={tEditor('deleteConfirmUnnamed')}
                            confirmDescription={t('deleteDescription')}
                        />
                    </TooltipDisabledReason>
                )}
                <TooltipDisabledReason reason={locked} className="flex-1">
                    <Button size="sm" className="flex-1" loading={busy === 'save'} disabled={!canSave} onClick={() => void save()}>
                        {trigger ? tEditor('saveChanges') : t('create')}
                    </Button>
                </TooltipDisabledReason>
            </PanelEditorFooter>
        </>
    )
}
