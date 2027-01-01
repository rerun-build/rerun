'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { createScheduleAction, deleteScheduleAction, getScheduleAction, listScheduleRunsAction, parseScheduleAction, scriptSupportAction, testScheduleAction, updateScheduleAction, type WorkspaceRoutine } from '@/app/api/_actions/agent-routines.actions'
import { adoptRunSession, RunHistoryList } from '@/components/agent/AgentRunHistory'
import { PanelDeleteButton, PanelEditorBody, PanelEditorFooter, PanelEditorHeader, PanelEditorShell } from '@/components/ui/panel-editor'
import { RunModelField, useRunModel } from '@/components/agent/RunModelField'
import { TaskNotifyField } from '@/components/agent/TaskNotifyField'
import { TaskOutcomeFooter } from '@/components/agent/TaskOutcomeFooter'
import { useAgentSetup } from '@/hooks/useAgentSetup'
import { installSessionTitle } from '@/lib/chat/install-marker'
import { TimezoneCombobox } from '@/components/agent/TimezoneCombobox'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { MarkdownTextarea } from '@/components/ui/markdown-textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useSession } from '@/supabase/session/SessionProvider'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useNow } from '@/hooks/useNow'
import { usePanelFocusRequest } from '@/hooks/usePanelFocusRequest'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineRun, EngineSchedule } from '@/lib/engine/types'
import { outcomeKey, type TaskOutcome } from '@/lib/schedules/outcomes'
import { CalendarClockIcon, HistoryIcon, PlusIcon } from '@/lib/icons'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelList, PanelListHeader } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { RoutineMenu } from '@/components/routines/RoutineMenu'
import { SchedulePicker } from '@/components/routines/schedule/SchedulePicker'
import { RoutinesSkeleton } from '@/components/routines/RoutinesSkeleton'
import { useRoutines } from '@/components/routines/useRoutines'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonRows } from '@/components/ui/skeleton'
import { useBoardStore } from '@/stores/board.store'
import { RoutineList } from '@rerun/ui/foreman'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { bestEffort, nextRunOf, runAtIso, sameTiming, shortScriptLimit, timingOf, validTimeZone, type RoutineTask, type RoutineTiming, type ScheduleKind } from '@rerun/contracts'
import { ModeLink, newScriptDraft, ScriptFields, ScriptGlyph, ScriptNotifyToggle, ScriptLastRunCard, ScriptOutcomeFooter, ScriptRunHistory, type ScriptDraft } from '@/components/agent/ScriptRoutine'
import { RoutineTaskFields } from '@/components/teach/RoutineTaskFields'
import { valuesFor } from '@/components/teach/taught-step'
import { useTaughtTasks } from '@/hooks/useTaughtTasks'
import { useMentionComputers } from '@/components/computers/useMentionComputers'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useState } from 'react'

type AgentPanelScheduledProps = {
    agentId: string
    agentName: string
    onOpenSession: (sessionId: string, title: string, runId: string | null) => void
    focusSlug?: string | null
    onFocusConsumed?: () => void
}

type View = { mode: 'list' } | { mode: 'create' } | { mode: 'edit'; slug: string } | { mode: 'runs'; slug: string; script: boolean }

export function AgentPanelScheduled({ agentId, agentName, onOpenSession, focusSlug, onFocusConsumed }: AgentPanelScheduledProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.agentPanelScheduled')
    const [outcomes, setOutcomes] = useState<Record<string, TaskOutcome>>({})
    const [view, setView] = useState<View>({ mode: 'list' })
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const loadRoutines = useCallback(() => readBootPartFor('agentRoutines', agentId), [agentId])
    const list = useRoutines({ load: loadRoutines, agentId, onRunStarted: (routine, sessionId, runId) => onOpenSession(sessionId, routine.name, runId) })
    const schedulesRefreshKey = useBoardStore(s => s.schedulesRefreshKey)
    const { computers } = useMentionComputers()
    const tPlace = useTranslations('computers.computerSelect')

    usePanelFocusRequest(focusSlug, onFocusConsumed, slug => setView({ mode: 'edit', slug }))

    useEffect(() => {
        let cancelled = false
        // How its last runs ended only adds to a row: without it, the row shows as it is.
        bestEffort(
            readBootPartFor('agentOutcomes', agentId).then(next => !cancelled && setOutcomes(next)),
            'task outcomes not read',
        )
        return () => {
            cancelled = true
        }
    }, [agentId, schedulesRefreshKey])

    const stepKey = view.mode === 'edit' || view.mode === 'runs' ? `${view.mode}:${view.slug}` : view.mode
    const stepDepth = view.mode === 'list' ? 0 : view.mode === 'runs' ? 2 : 1
    const backToList = () => setView({ mode: 'list' })
    const backToSavedList = () => {
        list.reload()
        backToList()
    }

    if (view.mode === 'create') {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <ScheduleEditor agentId={agentId} agentName={agentName} onDone={backToSavedList} onBack={backToList} />
            </PanelSteps>
        )
    }

    if (view.mode === 'edit') {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <ScheduleEditor agentId={agentId} agentName={agentName} slug={view.slug} onDone={backToSavedList} onBack={backToList} onShowHistory={script => setView({ mode: 'runs', slug: view.slug, script })} onOpenSession={onOpenSession} />
            </PanelSteps>
        )
    }

    if (view.mode === 'runs') {
        const backToEditor = () => setView({ mode: 'edit', slug: view.slug })
        if (view.script) {
            return (
                <PanelSteps stepKey={stepKey} depth={stepDepth}>
                    <ScriptRunHistory agentId={agentId} slug={view.slug} title={list.routines?.find(s => s.slug === view.slug)?.name ?? view.slug} onBack={backToEditor} />
                </PanelSteps>
            )
        }
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <ScheduleRuns agentId={agentId} schedule={list.routines?.find(s => s.slug === view.slug)} slug={view.slug} onBack={() => setView({ mode: 'edit', slug: view.slug })} onOpenSession={onOpenSession} />
            </PanelSteps>
        )
    }

    if (list.error) {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <ReadError className="m-3 w-auto" error={list.error} onRetry={list.retry} />
            </PanelSteps>
        )
    }

    if (!list.routines) {
        return (
            <PanelSteps stepKey={stepKey} depth={stepDepth}>
                <RoutinesSkeleton withAgent={false} className="h-full pt-[2.875rem]" />
            </PanelSteps>
        )
    }

    const openEditor = (routine: WorkspaceRoutine) => setView({ mode: 'edit', slug: routine.slug })
    const placeOf = (routine: WorkspaceRoutine) => {
        if (routine.kind !== 'script' || routine.runsTask) return undefined
        if (!routine.runsOn) return tPlace('workspaceMachine')
        // Unread, the list would call every computer unlinked.
        if (!computers) return undefined
        return computers.find(computer => computer.id === routine.runsOn)?.name ?? tPlace('unlinkedComputer')
    }
    const routines = list.routines.map(routine => ({ ...routine, place: placeOf(routine) }))
    const footerOf = (routine: WorkspaceRoutine) => {
        const outcome = outcomes[outcomeKey('schedule', routine.slug)]
        if (routine.kind !== 'script') return <TaskOutcomeFooter outcome={outcome} lastStartedAt={routine.lastRunAt} />
        // A script with no limit may run for days before it ends once: its row already says it is running.
        if (routine.runningSince && (!outcome || outcome.status === 'cancelled')) return null
        return <ScriptOutcomeFooter outcome={outcome} lastStartedAt={routine.lastRunAt} />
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
                <PanelListHeader countLabel={t('count', { count: list.routines.length })}>
                    {newButton}
                </PanelListHeader>

                {list.routines.length === 0 ? (
                    <EmptyState
                        icon={CalendarClockIcon}
                        title={t('emptyTitle')}
                        description={t('emptyDescription')}
                        action={newButton}
                    />
                ) : (
                    <RoutineList
                        routines={routines}
                        now={list.now}
                        onOpen={openEditor}
                        onToggle={canManage ? list.toggle : undefined}
                        isSaving={list.isSaving}
                        renamingKey={list.renamingKey}
                        onRename={list.rename}
                        onCancelRename={list.cancelRename}
                        renderMenu={routine => <RoutineMenu routine={routine} canRename={list.canRename && canManage} onRename={() => list.startRename(routine)} onEdit={() => openEditor(routine)} onRunNow={() => list.runNow(routine)} />}
                        renderLeading={routine => (routine.kind === 'script' ? <ScriptGlyph task={routine.runsTask} /> : <CoworkerGlyph agentId={agentId} />)}
                        renderFooter={footerOf}
                        className="min-h-0 flex-1 pt-1"
                    />
                )}
            </div>
        </PanelSteps>
    )
}

function CoworkerGlyph({ agentId }: { agentId: string }) {
    return (
        <span className="flex size-7 items-center justify-center rounded-lg bg-muted">
            <AgentBuddy agentId={agentId} size={18} animated={false} facing="right" />
        </span>
    )
}

const NEW_ROUTINE: RoutineTiming = { mode: 'cron', cron: '0 8 * * *', everyWeeks: null }
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

function ScheduleEditor({ agentId, agentName, slug, onDone, onBack, onShowHistory, onOpenSession }: { agentId: string; agentName: string; slug?: string; onDone: () => void; onBack: () => void; onShowHistory?: (script: boolean) => void; onOpenSession?: (sessionId: string, title: string, runId: string | null) => void }) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.agentPanelScheduled.editor')
    const tScript = useTranslations('agent.agentPanelScheduled.script')
    const tErrors = useTranslations('errors')
    const tTeach = useTranslations('desktop.teach')
    const errorText = useErrorText()
    const isEdit = !!slug
    const { pick, setPick, availableGroups, providerFor, agentModel, smartRoutingAvailable } = useRunModel(agentId)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = canManage ? undefined : boxManageReason
    const [loading, setLoading] = useState(isEdit)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [timing, setTiming] = useState<RoutineTiming>(NEW_ROUTINE)
    // As the engine keeps it, null for a new routine. `ranOnce`: a one-off its run switched off.
    const [saved, setSaved] = useState<{ timing: RoutineTiming; timezone: string; ranOnce: boolean } | null>(null)
    const nowMs = useNow(30_000)
    const now = useMemo(() => new Date(nowMs), [nowMs])
    // A new routine starts in the workspace's zone, or the browser's; an existing one is read back with its own below.
    const workspaceTimezone = useSession().workspace?.timezone
    const [timezone, setTimezone] = useState(() => (slug ? '' : workspaceTimezone || browserZone()))
    const [enabled, setEnabled] = useState(true)
    const [savedEnabled, setSavedEnabled] = useState(true)
    const [body, setBody] = useState('')
    // The instruction and the command are kept apart, so switching back and forth loses neither.
    const [command, setCommand] = useState('')
    const [kind, setKind] = useState<ScheduleKind | 'task'>('instruction')
    const [script, setScript] = useState<ScriptDraft>(newScriptDraft)
    const [task, setTask] = useState<RoutineTask | null>(null)
    const shown = useTaughtTasks(agentId)
    const savedTasks = useMemo(() => (shown.data ?? []).filter(each => each.saved), [shown.data])
    const taskVersion = savedTasks.find(each => each.slug === task?.slug)?.saved
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [testing, setTesting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [canRename, setCanRename] = useState(false)
    const setup = useAgentSetup(agentId)
    // Null until the engine answers. An engine older than script routines would keep the command as an
    // instruction for the model, so the link waits for it.
    const [canScript, setCanScript] = useState<boolean | null>(null)
    const [longScripts, setLongScripts] = useState(false)

    useEffect(() => {
        let cancelled = false
        void scriptSupportAction(agentId).then(support => {
            if (cancelled) return
            setCanScript(support.scripts)
            setLongScripts(support.longScripts)
        })
        return () => {
            cancelled = true
        }
    }, [agentId])

    useEffect(() => {
        if (!slug) return
        setLoading(true)
        getScheduleAction(agentId, slug)
            .then(found => {
                if (found) {
                    const s = found.schedule
                    setCanRename(found.canRename)
                    setName(s.name)
                    setDescription(s.description ?? '')
                    const zone = validTimeZone(s.timezone) ?? ''
                    const read = timingOf(s, zone)
                    setTiming(read)
                    setTimezone(zone)
                    setSaved({ timing: read, timezone: zone, ranOnce: Boolean(s.runAt && s.lastRunAt && !s.enabled) })
                    setEnabled(s.enabled ?? true)
                    setSavedEnabled(s.enabled ?? true)
                    setPick({ connectionId: s.connectionId ?? null, model: s.model, smartRoute: s.smartRoute })
                    setKind(s.script?.task ? 'task' : s.kind)
                    if (s.script?.task) {
                        const { task: runs, ...settings } = s.script
                        setTask(runs)
                        setScript(settings)
                    } else if (s.kind === 'script') {
                        setCommand(s.body ?? '')
                        setScript(s.script ?? newScriptDraft())
                    } else setBody(s.body ?? '')
                }
            })
            .finally(() => setLoading(false))
    }, [agentId, slug, setPick])

    const retimed = !saved || timezone !== saved.timezone || !sameTiming(timing, saved.timing)

    // A one-off is switched off by its run: a new time is asked for it to run again.
    const changeTiming = (next: RoutineTiming) => {
        setTiming(next)
        if (!saved?.ranOnce) return
        setEnabled(true)
        setSaved({ ...saved, ranOnce: false })
    }

    const describeTiming = async (text: string) => {
        const result = await parseScheduleAction(text, { nowIso: new Date().toISOString(), timezone: timezone || browserZone() })
        if (!result.success) return { error: errorText(result) }
        const { cron, runAt, everyWeeks, weeksFrom } = result.data
        const namedZone = validTimeZone(result.data.timezone)
        // A date is an instant, right in any zone; a rhythm would run at the hour of another zone than the one named.
        if (cron && result.data.timezone && !namedZone) return { error: errorText({ code: 'scheduleNotUnderstood' }) }
        if (namedZone) setTimezone(namedZone)
        return { timing: timingOf({ cron: cron ?? null, runAt: runAt ?? null, everyWeeks, weeksFrom }, namedZone || timezone) }
    }

    const handleSave = useCallback(async () => {
        setSaving(true)
        setError(null)
        // Every week is sent as 1, so a routine made weekly again drops its cadence. A timing left as it was
        // is not sent: a one-off that ran can be renamed.
        const scheduling = !retimed
            ? {}
            : timing.mode === 'cron'
              ? { cron: timing.cron.trim(), runAt: undefined, everyWeeks: timing.everyWeeks ?? 1, weeksFrom: timing.weeksFrom }
              : { runAt: runAtIso(timing.runAtLocal, timezone) ?? '', cron: undefined }
        // A script runs no model: it carries its command and its settings instead.
        const withoutModel = { kind: 'script' as const, connectionId: null, provider: null, model: null }
        const run = kind === 'task' && task && taskVersion ? { ...withoutModel, script: { ...script, runsOn: null, timeoutSec: shortScriptLimit(script.timeoutSec), task: { slug: task.slug, values: valuesFor(taskVersion, task.values) } }, body: '' } : kind === 'script' ? { ...withoutModel, script, body: command } : { kind: 'instruction' as const, script: null, body, connectionId: pick.connectionId, provider: providerFor(pick), model: pick.model, smartRouting: !!pick.smartRoute }
        const result = isEdit
            ? await updateScheduleAction(agentId, slug!, { name: canRename ? name.trim() : undefined, description, timezone: timezone.trim() || undefined, enabled, ...run, ...scheduling })
            : await createScheduleAction(agentId, { name, description, timezone: timezone.trim() || undefined, ...run, ...scheduling })
        setSaving(false)
        if (result.success) useBoardStore.getState().requestSchedulesRefresh()
        if (result.success) onDone()
        else setError(errorText(result, t('saveFailed')))
    }, [agentId, slug, isEdit, canRename, name, description, timing, retimed, timezone, enabled, pick, body, command, kind, script, task, taskVersion, onDone, providerFor, t, errorText])

    const handleTest = useCallback(async () => {
        if (!slug) return
        setTesting(true)
        setError(null)
        try {
            const result = await testScheduleAction(agentId, slug)
            if (!result.success || !result.runId) {
                setError(errorText(result, t('runFailed')))
                return
            }
            if (!result.sessionId) {
                onShowHistory?.(kind !== 'instruction')
                return
            }
            const title = name.trim() || slug
            const sessionId = await adoptRunSession(agentId, result.sessionId, title)
            onOpenSession?.(sessionId, title, result.runId)
        } catch (err) {
            setError(err instanceof Error ? err.message : t('runFailed'))
        } finally {
            setTesting(false)
        }
    }, [agentId, slug, name, kind, onOpenSession, onShowHistory, t, errorText])

    const handleDelete = useCallback(async () => {
        if (!slug) return
        setDeleting(true)
        const result = await deleteScheduleAction(agentId, slug)
        setDeleting(false)
        if (result.success) useBoardStore.getState().requestSchedulesRefresh()
        if (result.success) onDone()
        else setError(errorText(result, t('deleteFailed')))
    }, [agentId, slug, onDone, t, errorText])

    if (loading) {
        return (
            <div className="p-3">
                <SkeletonRows rows={6} />
            </div>
        )
    }

    const isScript = kind !== 'instruction'
    const problem = error ?? (kind === 'task' && shown.data && !taskVersion ? tErrors('taughtTaskGone') : null)
    const runs = { instruction: body.trim(), script: command.trim(), task: taskVersion }[kind]
    const canSave = name.trim() && runs && (timing.mode === 'cron' ? timing.cron.trim() : !retimed || nextRunOf(timing, timezone, now))
    // Mirrors the engine, which refuses a manual run of a task still paused for the install: that run
    // would get the install prompt and ask its questions a second time.
    const waitingForSetup = setup.pending && !savedEnabled

    return (
        <PanelEditorShell>
            <PanelEditorHeader title={isEdit ? (canManage ? t('titleEdit') : t('titleReadOnly')) : t('titleNew')} onBack={onBack}>
                {isEdit && onShowHistory && (
                    <Button size="sm" variant="ghost" onClick={() => onShowHistory(isScript)}>
                        <HistoryIcon className="size-3.5 me-1" /> {t('history')}
                    </Button>
                )}
            </PanelEditorHeader>
            <PanelEditorBody>
                {problem && <p className="text-xs text-destructive">{problem}</p>}
                {slug && isScript && onShowHistory && <ScriptLastRunCard agentId={agentId} slug={slug} onShowHistory={() => onShowHistory(true)} />}
                <Input label={t('name')} helperText={isEdit && !canRename ? t('nameLockedHelper') : undefined} hideRequired value={name} onChange={e => setName(e.target.value)} disabled={!canManage || (isEdit && !canRename)} maxLength={120} placeholder={t('namePlaceholder')} className="h-8 text-sm" />
                <Input label={t('description')} hideRequired value={description} onChange={e => setDescription(e.target.value)} disabled={!canManage} placeholder={t('descriptionPlaceholder')} className="h-8 text-sm" />

                <SchedulePicker timing={timing} saved={saved?.timing} timezone={timezone} now={now} disabled={!canManage} onChange={changeTiming} onDescribe={describeTiming} />

                <Field label={t('timezone')}>
                    <TimezoneCombobox value={timezone} onChange={setTimezone} placeholder="Europe/Paris" disabled={!canManage} />
                </Field>

                {isScript ? (
                    <>
                        {kind === 'script' ? (
                            <ScriptFields script={script} onScript={setScript} longLimits={longScripts} command={command} onCommand={setCommand} disabled={!canManage} onInstructionInstead={() => setKind('instruction')} />
                        ) : (
                            <>
                                {shown.data ? (
                                    savedTasks.length > 0 && <RoutineTaskFields tasks={savedTasks} slug={task?.slug ?? ''} values={task?.values ?? {}} onChange={setTask} disabled={!canManage} />
                                ) : shown.error ? (
                                    <ReadError error={shown.error} onRetry={shown.retry} />
                                ) : (
                                    <SkeletonRows rows={2} />
                                )}
                                <ModeLink label={tScript('instructionInstead')} onClick={() => setKind('instruction')} disabled={!canManage} />
                            </>
                        )}
                        <PanelList>
                            <ScriptNotifyToggle script={script} onScript={setScript} disabled={!canManage} />
                            {isEdit && <PanelToggle title={t('enabled')} checked={enabled} disabled={!canManage} onCheckedChange={setEnabled} />}
                        </PanelList>
                    </>
                ) : (
                    <>
                        <RunModelField id="schedule-model" value={pick} onChange={setPick} availableGroups={availableGroups} agentModel={agentModel} disabled={!canManage} helperText={t('modelHelper')} smartRoutingAvailable={smartRoutingAvailable} />

                        {(isEdit || slug) && (
                            <PanelList>
                                {isEdit && <PanelToggle title={t('enabled')} checked={enabled} disabled={!canManage} onCheckedChange={setEnabled} />}
                                {slug && <TaskNotifyField agentId={agentId} source="schedule" slug={slug} />}
                            </PanelList>
                        )}

                        <MarkdownTextarea label={t('prompt')} dialogTitle={t('promptDialogTitle')} helperText={t('promptHelper')} value={body} onChange={setBody} disabled={!canManage} className="text-xs min-h-32 font-mono" placeholder={t('promptPlaceholder')} />
                        <TooltipDisabledReason reason={canScript === false ? tErrors('scriptRoutineNeedsUpdate') : undefined} className="self-start">
                            <ModeLink label={tScript('runInstead')} onClick={() => setKind('script')} disabled={!canManage || canScript !== true} />
                        </TooltipDisabledReason>
                        {savedTasks.length > 0 && (
                            <ModeLink
                                label={tTeach('taskInstead')}
                                onClick={() => {
                                    setKind('task')
                                    setTask(current => current ?? { slug: savedTasks[0]!.slug, values: {} })
                                }}
                                disabled={!canManage}
                            />
                        )}
                    </>
                )}

                {isEdit && waitingForSetup && (
                    <p className="text-xs text-muted-foreground">
                        {setup.sessionId
                            ? t.rich('setupPendingContinue', {
                                  link: chunks => (
                                      <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setup.sessionId && onOpenSession?.(setup.sessionId, installSessionTitle(agentName), null)}>
                                          {chunks}
                                      </Button>
                                  ),
                              })
                            : t('setupPendingStart')}
                    </p>
                )}
            </PanelEditorBody>
            <PanelEditorFooter>
                {isEdit && (
                    <TooltipDisabledReason reason={manageReason}>
                        <PanelDeleteButton
                            label={t('delete')}
                            busy={deleting}
                            disabled={!canManage}
                            onClick={handleDelete}
                            confirmTitle={name ? t('deleteConfirm', { name }) : t('deleteConfirmUnnamed')}
                            confirmDescription={t('deleteDescription')}
                        />
                    </TooltipDisabledReason>
                )}
                {isEdit && (
                    <Button size="sm" variant="outline" className="flex-1" loading={testing} onClick={handleTest} disabled={saving || waitingForSetup}>
                        {isScript ? tScript('runNow') : t('testRun')}
                    </Button>
                )}
                <TooltipDisabledReason reason={manageReason} className="flex-1">
                    <Button size="sm" className="flex-1" loading={saving} onClick={handleSave} disabled={testing || !canSave || !canManage}>
                        {isEdit ? t('saveChanges') : t('create')}
                    </Button>
                </TooltipDisabledReason>
            </PanelEditorFooter>
        </PanelEditorShell>
    )
}

// --- Run history (per schedule) ---

function ScheduleRuns({ agentId, schedule, slug, onBack, onOpenSession }: { agentId: string; schedule?: Pick<EngineSchedule, 'name'>; slug: string; onBack: () => void; onOpenSession: (sessionId: string, title: string, runId: string | null) => void }) {
    const t = useTranslations('agent.agentPanelScheduled')
    const loadRuns = useCallback(() => listScheduleRunsAction(agentId, slug), [agentId, slug])
    const title = schedule?.name ?? slug
    const openRun = useCallback(async (run: EngineRun) => {
        const sessionId = await adoptRunSession(agentId, run.sessionId, title)
        onOpenSession(sessionId, title, run.status === 'running' ? run.id : null)
    }, [agentId, title, onOpenSession])
    return <RunHistoryList title={title} loadRuns={loadRuns} emptyIcon={CalendarClockIcon} emptyLabel={t('noExecutions')} onBack={onBack} onSelectRun={openRun} />
}
