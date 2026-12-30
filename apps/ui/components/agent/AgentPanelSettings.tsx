'use client'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { renameForemanAction } from '@/app/api/_actions/foreman-name.actions'
import { saveMemberInstructionsAction } from '@/app/api/_actions/member-instructions.actions'
import { useCoworkerBackups } from '@/components/agent/backups/useCoworkerBackups'
import { useCoworkerRoutes } from '@/components/agent/routes/useCoworkerRoutes'
import { AgentSettingsRows } from '@/components/agent/settings/AgentSettingsRows'
import type { InstructionsSetting } from '@/components/agent/settings/types'
import { useCoworkerAccess } from '@/components/agent/settings/useCoworkerAccess'
import { useCoworkerActive } from '@/components/agent/settings/useCoworkerActive'
import { useCoworkerVariables, useVariablesRead, type VariablesRead } from '@/components/agent/settings/useCoworkerVariables'
import { useRevocableLinks, useSharedLinks, type SharedLinks } from '@/components/agent/share/useSharedLinks'
import { DeleteAgentDialog } from '@/components/dialogs/DeleteAgentDialog'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import { configSaved, trackConfigSave } from '@/lib/agents/pending-config-saves'
import type { IsoAgent } from '@/lib/board/types'
import { readBootPart, readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineAgentDetail, EngineVerbosity } from '@/lib/engine/types'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { agentKindPolicy } from '@rerun/contracts'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { useController, useForm } from 'react-hook-form'
import { toast } from 'sonner'

type ConfigValues = { soul: string; verbosity: EngineVerbosity; instructions: string }

type LoadedConfig = {
    detail: EngineAgentDetail | null
    // The person's own instructions to the Chief of Staff, null where they have none to write.
    member: { instructions: string | null } | null
}

// Whether its machine keeps routes and a backup chain per coworker.
type Supports = { routes: boolean; backups: boolean }

type LoadedSettingsProps = { agent: IsoAgent; loaded: LoadedConfig; readError: unknown; onRetry: () => void; supports: Supports | undefined; variablesRead: VariablesRead; linksRead: SharedLinks }

// A switched-off coworker is not asked, an unreachable engine does not answer: nothing of the configuration
// shows, so nothing empty can be saved over it.
const NOTHING_READ: LoadedConfig = { detail: null, member: null }

// Mounted for one coworker, and again once it is switched back on: what was read for another one, or before
// a change saved since, never lands in this form, where saving it would write the wrong soul.
export function AgentPanelSettings({ agent }: { agent: IsoAgent }) {
    return <ReadSettings key={`${agent.id}:${agent.disabledAt ? 'off' : 'on'}`} agent={agent} />
}

// Everything is asked here, at once: it goes out as one GET, where a read made by a setting of its own would
// wait for the configuration first.
function ReadSettings({ agent }: { agent: IsoAgent }) {
    const reachableId = agent.disabledAt ? null : agent.id
    const { data, error, retry } = useActionRead<LoadedConfig>(reachableId, async () => {
        await configSaved(agent.id)
        const [detail, member] = await Promise.all([readBootPartFor('agentDetail', agent.id), agent.kind === 'foreman' ? readBootPart('memberInstructions') : null])
        if (!detail) throw new Error('The engine did not answer')
        return { detail, member }
    })
    const { data: supports, retry: readSupportsAgain } = useActionRead<Supports>(reachableId, async () => {
        const [routes, backups] = await Promise.all([readBootPartFor('agentRoutesSupport', agent.id).catch(() => false), readBootPartFor('agentBackupsSupport', agent.id).catch(() => false)])
        return { routes, backups }
    })
    const variablesRead = useVariablesRead(reachableId)
    const linksRead = useSharedLinks(agentKindPolicy(agent.kind ?? 'coworker').shareable ? agent.id : null)
    const loaded = !reachableId || error ? NOTHING_READ : data
    const readAgain = () => {
        retry()
        readSupportsAgain()
        void variablesRead.refresh()
    }

    if (!loaded) return <SettingsSkeleton />
    return <LoadedSettings agent={agent} loaded={loaded} readError={error} onRetry={readAgain} supports={supports} variablesRead={variablesRead} linksRead={linksRead} />
}

function LoadedSettings({ agent, loaded: { detail, member }, readError, onRetry, supports, variablesRead, linksRead }: LoadedSettingsProps) {
    const t = useTranslations('agent.agentPanelSettings')
    const tModes = useTranslations('notifications.settings.modes')
    const errorText = useErrorText()
    const policy = agentKindPolicy(agent.kind ?? 'coworker')
    const canManage = useCanOnAgent('coworkers.edit', agent.id)
    const editReason = useAgentPermissionReason('coworkers.edit', agent.id)
    const manageReason = canManage ? undefined : editReason
    const canDelete = useCanOnAgent('coworkers.delete', agent.id)
    const deleteReason = useAgentPermissionReason('coworkers.delete', agent.id)
    const renameAgent = useBoardStore(s => s.renameAgent)
    const openNotifications = useNotificationsStore(s => s.openNotifications)
    const { ruleOf } = useNotificationPrefs()

    const active = useCoworkerActive(agent, manageReason)
    const { routes, dialog: routesDialog } = useCoworkerRoutes({ agentId: agent.id, detail, supported: supports?.routes, manageReason })
    const backups = useCoworkerBackups({ agentId: agent.id, detail, supported: supports?.backups, manageReason })
    const variables = useCoworkerVariables({ agentId: agent.id, read: variablesRead, disabledReason: manageReason })
    const links = useRevocableLinks(agent.id, linksRead)
    const { access, dialog: accessDialog } = useCoworkerAccess(agent)

    const [saveError, setSaveError] = useState<string | null>(null)
    const form = useForm<ConfigValues>({
        defaultValues: { soul: detail?.soul ?? '', verbosity: detail?.config.verbosity ?? 'normal', instructions: member?.instructions ?? '' },
    })
    const { control, formState } = form
    const { field: soul } = useController({ control, name: 'soul' })
    const { field: verbosity } = useController({ control, name: 'verbosity' })
    const { field: ownInstructions } = useController({ control, name: 'instructions' })
    const instructionsEdited = Boolean(member && formState.dirtyFields.instructions)
    // A member who cannot manage it saves their own instructions and nothing else.
    const canSave = canManage || instructionsEdited

    const saveConfig = async (values: ConfigValues) => {
        setSaveError(null)
        // Only when edited: what the chat saved since the panel opened is not written over.
        if (instructionsEdited) {
            const result = await saveMemberInstructionsAction(values.instructions)
            if (!result.ok) {
                setSaveError(errorText(result, t('saveFailed')))
                return
            }
            form.resetField('instructions', { defaultValue: result.instructions ?? '' })
        }
        if (canManage) {
            // Note: provider/model are intentionally omitted here — they are owned by the
            // in-chat ModelSelector. Including them would overwrite the user's selection.
            const result = await updateAgentConfigAction(agent.id, policy.soulEditable ? { soul: values.soul, verbosity: values.verbosity } : { verbosity: values.verbosity })
            if (!result.success) {
                setSaveError(errorText(result, t('saveFailed')))
                return
            }
        }
        form.reset(form.getValues())
    }
    const save = form.handleSubmit(values => trackConfigSave(agent.id, saveConfig(values)))

    const discard = () => {
        form.reset()
        setSaveError(null)
    }

    const rename = (name: string) => {
        // The Chief of Staff's name is the workspace's, written on the hub: its engine keeps its own.
        if (agent.kind !== 'foreman') return renameAgent(agent.id, name)
        const { name: previous, setName } = useForemanStore.getState()
        // A name typed again in the meantime is the one to keep.
        const settle = (settled: string | null) => {
            if (useForemanStore.getState().name === name) setName(settled)
        }
        const refuse = (refusal: Refusal) => {
            settle(previous)
            toast.error(errorText(refusal))
        }
        setName(name)
        renameForemanAction(name).then(
            result => (result.ok ? settle(result.name) : refuse(result)),
            () => refuse({ code: 'saveForemanNameFailed' })
        )
    }

    const instructions = (): InstructionsSetting | undefined => {
        if (detail && policy.soulEditable) return { kind: 'soul', value: soul.value, onChange: soul.onChange, readOnlyReason: manageReason }
        if (member) return { kind: 'own', value: ownInstructions.value, onChange: ownInstructions.onChange }
        return undefined
    }

    // Switched off by hand, its Active row says it all.
    const notice = agent.disabledAt ? (active ? undefined : <p className="text-xs text-muted-foreground">{t('inactive')}</p>) : detail ? undefined : <ReadError title={t('unreachable')} error={readError} onRetry={onRetry} />

    return (
        <>
            <AgentSettingsRows
                notice={notice}
                name={agent.name}
                onRename={rename}
                readOnlyReason={manageReason}
                active={active}
                instructions={instructions()}
                verbosity={detail ? { value: verbosity.value, onChange: verbosity.onChange } : undefined}
                routes={routes}
                backups={backups}
                access={access}
                links={links}
                accessError={linksRead.error ? <ReadError error={linksRead.error} onRetry={linksRead.retry} /> : undefined}
                variables={variables}
                notifications={{ value: tModes(`${ruleOf(agent.id).mode}.label`), onOpen: () => openNotifications(agent.id) }}
                remove={
                    policy.deletable
                        ? {
                              disabledReason: canDelete ? undefined : deleteReason,
                              confirm: button => (
                                  <DeleteAgentDialog agentId={agent.id} agentName={agent.name}>
                                      {button}
                                  </DeleteAgentDialog>
                              ),
                          }
                        : undefined
                }
                bar={<UnsavedChangesBar className="-mx-3" dirty={formState.isDirty} saving={formState.isSubmitting} error={saveError} disabledReason={canSave ? undefined : manageReason} onSave={() => void save()} onDiscard={discard} />}
            />
            {routesDialog}
            {accessDialog}
        </>
    )
}

function SettingsSkeleton() {
    return (
        <div className="flex flex-col gap-5 p-3">
            {[3, 2, 2].map((rows, group) => (
                <SkeletonPanelRows key={group} rows={rows} leading className="p-0" />
            ))}
        </div>
    )
}
