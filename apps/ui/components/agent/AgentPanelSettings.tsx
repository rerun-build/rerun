'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { activateAgentAction, deactivateAgentAction, updateAgentConfigAction, updateAgentKeysAction } from '@/app/api/_actions/agent.actions'
import { AgentVariables } from '@/components/agent/AgentVariables'
import { CoworkerRoutesSection } from '@/components/agent/routes/CoworkerRoutesSection'
import { CoworkerBackupsSection } from '@/components/agent/backups/CoworkerBackupsSection'
import type { AgentVariableItem } from '@/lib/services/agent-variables'
import { PanelEditorBody, PanelEditorShell } from '@/components/ui/panel-editor'
import { AgentAccessRow } from '@/components/agent/AgentAccessRow'
import { saveMemberInstructionsAction } from '@/app/api/_actions/member-instructions.actions'
import { SharedLinksSection } from '@/components/agent/share/SharedLinksSection'
import { useSharedLinks } from '@/components/agent/share/useSharedLinks'
import { DeleteAgentDialog } from '@/components/dialogs/DeleteAgentDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Form, FormControl, FormField, FormItem } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Skeleton, SkeletonForm } from '@/components/ui/skeleton'
import { Segmented } from '@/components/ui/segmented'
import { MarkdownTextarea } from '@/components/ui/markdown-textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useEntitlements } from '@/hooks/useEntitlements'
import { MEMBER_INSTRUCTIONS_MAX, VERBOSITY_LEVELS, agentKindPolicy } from '@rerun/contracts'
import { renameForemanAction } from '@/app/api/_actions/foreman-name.actions'
import { useForemanStore } from '@/stores/foreman.store'
import { configSaved, trackConfigSave } from '@/lib/agents/pending-config-saves'
import { readBootPart, readBootPartFor } from '@/lib/boot/read-boot-part'
import type { BootParts } from '@/app/api/bootstrap/parts'
import { canSwitchBackOnReason, type IsoAgent } from '@/lib/board/types'
import type { EngineAgentDetail, EngineVerbosity } from '@/lib/engine/types'
import { useBoardStore } from '@/stores/board.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { BellIcon, Trash2Icon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

type AgentPanelSettingsProps = {
    agent: IsoAgent
}

type ConfigValues = { soul: string; verbosity: EngineVerbosity; instructions: string }

// The save button lives in the floating bar, outside the <form>: it targets it by its id.
const SETTINGS_FORM_ID = 'agent-settings-form'

const readVariables = (agentId: string) => readBootPartFor('agentVariables', agentId).catch(() => null)

type AgentVariablesRead = { variables: AgentVariableItem[] | null | undefined; refresh: () => Promise<void> }

// `undefined` while the engine answers, `null` when it cannot: an empty state before the answer would
// claim the coworker keeps nothing. The answer is kept with the coworker it is about, so another
// coworker's list never shows under this one while its own loads. No id reads nothing.
function useAgentVariables(agentId: string | null): AgentVariablesRead {
    const [loaded, setLoaded] = useState<{ agentId: string; variables: AgentVariableItem[] | null } | null>(null)

    const refresh = useCallback(async () => {
        if (agentId === null) return
        setLoaded({ agentId, variables: await readVariables(agentId) })
    }, [agentId])

    useEffect(() => {
        if (agentId === null) return
        let cancelled = false
        void readVariables(agentId).then(variables => {
            if (!cancelled) setLoaded({ agentId, variables })
        })
        return () => {
            cancelled = true
        }
    }, [agentId])

    return { variables: loaded?.agentId === agentId ? loaded.variables : undefined, refresh }
}

function AgentVariablesSection({ agentId, read: { variables, refresh }, disabledReason }: { agentId: string; read: AgentVariablesRead; disabledReason?: string }) {
    const errorText = useErrorText()

    const apply = async (body: { set?: Record<string, string>; remove?: string[] }) => {
        const result = await updateAgentKeysAction(agentId, body)
        if (!result.success) return errorText(result)
        await refresh()
        return null
    }

    if (variables === undefined) {
        return (
            <div className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-11 w-full rounded-md" />
                <Skeleton className="h-4 w-56" />
            </div>
        )
    }
    if (variables === null) return null
    return <AgentVariables variables={variables} disabledReason={disabledReason} onReplace={(name, value) => apply({ set: { [name]: value } })} onRemove={name => apply({ remove: [name] })} />
}

export function AgentPanelSettings({ agent }: AgentPanelSettingsProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agent.id)
    const deleteReason = useAgentPermissionReason('coworkers.delete', agent.id)
    const t = useTranslations('agent.agentPanelSettings')
    const tInstructions = useTranslations('agent.memberInstructions')
    const errorText = useErrorText()
    const verbosityOptions = useMemo(() => VERBOSITY_LEVELS.map((value: EngineVerbosity) => ({ value, label: t(`verbosity.${value}`) })), [t])
    const renameAgent = useBoardStore(s => s.renameAgent)
    const openNotifications = useNotificationsStore(s => s.openNotifications)
    const canManage = useCanOnAgent('coworkers.edit', agent.id)
    const canDelete = useCanOnAgent('coworkers.delete', agent.id)
    const manageReason = canManage ? undefined : boxManageReason
    const policy = agentKindPolicy(agent.kind ?? 'coworker')
    // Switched back on, its configuration becomes readable again: the form is read anew.
    const switchedOff = Boolean(agent.disabledAt)
    const [name, setName] = useState(agent.name)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [saveError, setSaveError] = useState<string | null>(null)
    // The person's own instructions to the Chief of Staff, shown once its machine has read them.
    const [ownInstructions, setOwnInstructions] = useState(false)
    const [detail, setDetail] = useState<EngineAgentDetail | null>(null)
    // Read with the rest rather than by the sections, which only mount once the form is in.
    const reachableId = switchedOff ? null : agent.id
    const { data: supports } = useActionRead(reachableId, async () => {
        const [routes, backups] = await Promise.all([readBootPartFor('agentRoutesSupport', agent.id).catch(() => false), readBootPartFor('agentBackupsSupport', agent.id).catch(() => false)])
        return { routes, backups }
    })
    const variables = useAgentVariables(reachableId)
    const sharedLinks = useSharedLinks(policy.shareable ? agent.id : null)

    const form = useForm<ConfigValues>({ defaultValues: { soul: '', verbosity: 'normal', instructions: '' } })
    const {
        formState: { isSubmitting, isDirty, dirtyFields },
    } = form
    const instructionsEdited = ownInstructions && Boolean(dirtyFields.instructions)
    // A member who cannot manage it saves their own instructions and nothing else.
    const canSave = canManage || instructionsEdited

    useEffect(() => {
        setName(agent.name)
    }, [agent.name])

    const commitName = useCallback(() => {
        const trimmed = name.trim()
        if (!trimmed) {
            setName(agent.name)
            return
        }
        if (trimmed === agent.name) return
        // The Chief of Staff's name is the workspace's, written on the hub: its engine keeps its own.
        if (agent.kind === 'foreman') {
            void renameForemanAction(trimmed).then(result => {
                if (result.ok) useForemanStore.getState().setName(result.name)
                else setError(errorText(result))
            })
            return
        }
        renameAgent(agent.id, trimmed)
    }, [name, agent.id, agent.name, agent.kind, renameAgent, errorText])

    const showConfig = useEffectEvent((detail: BootParts['agentDetail'], instructions: BootParts['memberInstructions']) => {
        if (!detail) {
            setError(t('unreachable'))
            return
        }
        setOwnInstructions(instructions !== null)
        setDetail(detail)
        form.reset({
            soul: detail.soul,
            verbosity: detail.config.verbosity,
            instructions: instructions?.instructions ?? '',
        })
    })
    const showUnreachable = useEffectEvent(() => setError(t('unreachable')))

    // What a coworker read before the panel moved to another one never lands in this form: saved, it
    // would write the first one's soul onto the second.
    useEffect(() => {
        let current = true
        setLoading(true)
        configSaved(agent.id)
            .then(() => Promise.all([readBootPartFor('agentDetail', agent.id), agent.kind === 'foreman' ? readBootPart('memberInstructions') : null]))
            .then(([detail, instructions]) => {
                if (current) showConfig(detail, instructions)
            })
            .catch(() => {
                if (current) showUnreachable()
            })
            .finally(() => {
                if (current) setLoading(false)
            })
        return () => {
            current = false
        }
    }, [agent.id, agent.kind, switchedOff])

    const saveConfig = async ({ soul, verbosity, instructions }: ConfigValues) => {
        setSaveError(null)
        // Only when edited: what the chat saved since the panel opened is not written over.
        if (instructionsEdited) {
            const result = await saveMemberInstructionsAction(instructions)
            if (!result.ok) {
                setSaveError(errorText(result, t('saveFailed')))
                return
            }
            form.resetField('instructions', { defaultValue: result.instructions ?? '' })
        }
        if (canManage) {
            // Note: provider/model are intentionally omitted here — they are owned by the
            // in-chat ModelSelector. Including them would overwrite the user's selection.
            const result = await updateAgentConfigAction(agent.id, policy.soulEditable ? { soul, verbosity } : { verbosity })
            if (!result.success) {
                setSaveError(errorText(result, t('saveFailed')))
                return
            }
        }
        form.reset(form.getValues())
    }
    const handleSave = form.handleSubmit(values => trackConfigSave(agent.id, saveConfig(values)))

    const discard = () => {
        form.reset()
        setSaveError(null)
    }

    if (loading) {
        return (
            <div className="flex flex-col gap-4 p-4">
                <SkeletonForm />
            </div>
        )
    }

    return (
        <PanelEditorShell>
            <PanelEditorBody>
                <TooltipDisabledReason reason={manageReason} className="flex w-full flex-col">
                    <Input
                        label={t('name')}
                        hideRequired
                        disabled={!canManage}
                        value={name}
                        onChange={e => setName(e.target.value)}
                        onBlur={commitName}
                        onKeyDown={e => {
                            if (e.key === 'Enter') e.currentTarget.blur()
                            if (e.key === 'Escape') {
                                setName(agent.name)
                                e.currentTarget.blur()
                            }
                        }}
                        className="h-8 text-xs"
                    />
                </TooltipDisabledReason>

                {policy.onBoard && canSwitchBackOnReason(agent.disabledReason) && <AgentActiveRow agent={agent} manageReason={manageReason} />}

                {/* A switched-off agent no longer answers: its engine detail is unreachable by
                    construction, not by failure. Only the switch, renaming and deletion remain
                    useful here. */}
                {agent.disabledAt ? <p className="text-xs text-muted-foreground">{t('inactive')}</p> : error && <p className="text-xs text-destructive">{error}</p>}

                <Separator />

                <Form {...form}>
                    <form id={SETTINGS_FORM_ID} onSubmit={handleSave} className="flex flex-col gap-4">
                        {policy.soulEditable && (
                            <FormField
                                control={form.control}
                                name="soul"
                                render={({ field }) => (
                                    <FormItem className="space-y-1">
                                        <TooltipDisabledReason reason={manageReason} className="flex w-full flex-col">
                                            <FormControl>
                                                <MarkdownTextarea label={t('soul.label')} dialogTitle={t('soul.dialogTitle')} className="text-xs min-h-32 font-mono" placeholder={t('soul.placeholder')} {...field} disabled={!canManage} />
                                            </FormControl>
                                        </TooltipDisabledReason>
                                    </FormItem>
                                )}
                            />
                        )}

                        <FormField
                            control={form.control}
                            name="verbosity"
                            render={({ field }) => (
                                <FormItem className="space-y-1">
                                    <Field label={t('verbosity.label')} helperText={t('verbosity.helper')}>
                                        <TooltipDisabledReason reason={manageReason} className="flex w-full flex-col">
                                            <FormControl>
                                                <Segmented options={verbosityOptions} value={field.value} onChange={field.onChange} className={canManage ? undefined : 'pointer-events-none opacity-60'} />
                                            </FormControl>
                                        </TooltipDisabledReason>
                                    </Field>
                                </FormItem>
                            )}
                        />

                        {ownInstructions && (
                            <FormField
                                control={form.control}
                                name="instructions"
                                render={({ field }) => (
                                    <FormItem className="space-y-1">
                                        <FormControl>
                                            <MarkdownTextarea label={tInstructions('label')} optional helperText={tInstructions('helper', { max: MEMBER_INSTRUCTIONS_MAX })} dialogTitle={tInstructions('dialogTitle')} placeholder={tInstructions('placeholder')} maxLength={MEMBER_INSTRUCTIONS_MAX} className="min-h-24 text-xs" {...field} />
                                        </FormControl>
                                    </FormItem>
                                )}
                            />
                        )}
                    </form>
                </Form>

                {!agent.disabledAt && detail && <CoworkerRoutesSection key={`routes-${agent.id}`} agentId={agent.id} detail={detail} supported={supports?.routes} manageReason={manageReason} />}

                {!agent.disabledAt && detail && <CoworkerBackupsSection key={agent.id} agentId={agent.id} detail={detail} supported={supports?.backups} manageReason={manageReason} />}

                {!agent.disabledAt && <AgentVariablesSection agentId={agent.id} read={variables} disabledReason={manageReason} />}

                {policy.shareable && <SharedLinksSection agentId={agent.id} links={sharedLinks} />}

                {policy.reach === 'box' && <AgentAccessRow agent={agent} />}

                <Field label={t('notifications.label')}>
                    <Button type="button" variant="outline" size="sm" className="w-full justify-start" onClick={() => openNotifications(agent.id)}>
                        <BellIcon className="size-3.5" />
                        {t('notifications.choose')}
                    </Button>
                </Field>

                {policy.deletable && (
                    <PanelRow
                        icon={Trash2Icon}
                        title={t('delete')}
                        actions={
                            <TooltipDisabledReason reason={canDelete ? undefined : deleteReason}>
                                <DeleteAgentDialog agentId={agent.id} agentName={agent.name}>
                                    <Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!canDelete}>
                                        {t('deleteButton')}
                                    </Button>
                                </DeleteAgentDialog>
                            </TooltipDisabledReason>
                        }
                    />
                )}

                {/* Out of the panel's padding: the bar floats 12 px from its edges, like in every other form. */}
                <UnsavedChangesBar className="-mx-3" dirty={isDirty} saving={isSubmitting} error={saveError} form={SETTINGS_FORM_ID} disabledReason={canSave ? undefined : manageReason} onDiscard={discard} />
            </PanelEditorBody>
        </PanelEditorShell>
    )
}

// On or off by hand. Switching back on needs a free slot, the same rule as the overlay of a coworker
// the plan switched off.
function AgentActiveRow({ agent, manageReason }: { agent: IsoAgent; manageReason: string | undefined }) {
    const t = useTranslations('agent.agentPanelSettings.active')
    const errorText = useErrorText()
    const { noFreeAgentSlot } = useEntitlements()
    const localActivateAgent = useBoardStore(s => s._localActivateAgent)
    const localDeactivateAgent = useBoardStore(s => s._localDeactivateAgent)
    const [busy, setBusy] = useState(false)
    const on = !agent.disabledAt
    const reason = manageReason ?? (!on && noFreeAgentSlot ? t('noFreeSlot') : undefined)

    const toggle = async (next: boolean) => {
        setBusy(true)
        const res = next ? await activateAgentAction(agent.id) : await deactivateAgentAction(agent.id)
        setBusy(false)
        if (!res.ok) {
            toast.error(next ? t('switchOnFailed') : t('switchOffFailed'), { description: errorText(res) })
            return
        }
        if (next) localActivateAgent(agent.id)
        else localDeactivateAgent(agent.id)
        toast.success(next ? t('switchedOn', { name: agent.name }) : t('switchedOff', { name: agent.name }))
    }

    return (
        <PanelToggle title={on ? t('onLabel') : t('offLabel')} description={on ? t('onHelper') : t('offHelper')} checked={on} disabled={busy} disabledReason={reason} onCheckedChange={next => void toggle(next)} />
    )
}
