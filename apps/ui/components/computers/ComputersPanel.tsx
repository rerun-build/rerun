'use client'

import { activeScreenGrants, isInterpreterProgram, remoteAccessModeSchema, type DesktopRemoteComputerState, type RemoteAccessMode, type RemoteComputerSettingsPatch, type TerminalTarget } from '@rerun/contracts'
import { formatBytes, shortRelativeTime } from '@rerun/i18n/format'
import { PanelList, PanelRow, PanelSection, PanelToggle, Skeleton, SkeletonPanelRows } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { removeMcpLaunchAction, removeScreenGrantAction, unlinkComputerAction, updateComputerSettingsAction } from '@/app/api/_actions/remote-computers.actions'
import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { PanelScroller } from '@/components/ui/panel-list'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCoworkerOptions } from '@/hooks/useCoworkerOptions'
import { useErrorText } from '@/hooks/useErrorText'
import { canOpenTerminal } from '@/lib/computers/terminal'
import { linkedAnywhere, linkHere } from '@/lib/computers/this-computer'
import type { ComputerItem, ComputersList } from '@/lib/computers/types'
import { desktopShell } from '@/lib/desktop-shell/client'
import { ChevronRightIcon, DownloadIcon, FolderIcon, MonitorIcon, TerminalIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { useSession } from '@/supabase/session/SessionProvider'

import { AllowedChip, ComputerHandle, ComputerNote, ComputerStatusBadge, OsTile, osGlyph, osLabel } from './ComputerBits'
import { ComputerJobs } from './ComputerJobs'
import { CoworkerApprovals } from './CoworkerApprovals'
import { useThisComputer } from './link-this-computer'
import { McpLaunches } from './McpLaunches'
import { RemoteAdminSetting } from './RemoteAdmin'
import { ScreenGrants } from './ScreenGrants'
import { ThisComputerLinkRow } from './ThisComputer'

type PanelProps = {
    list: ComputersList | null
    error: string | null
    onChanged: () => Promise<void> | void
    // Opens the This computer page of My account, where the computer the app runs on is set.
    onOpenSettings: () => void
    // Absent where no window can open.
    onOpenTerminal?: OpenTerminal
}

type OpenTerminal = (target: TerminalTarget, title: string) => void

// The dialog of the workspace menu, next to the Vault and the AI providers: the computers linked to
// the workspace, then one computer's settings in a drill-in.
export function ComputersPanel({ list, error, onChanged, onOpenSettings, onOpenTerminal }: PanelProps) {
    const t = useTranslations('computers')
    const tDetail = useTranslations('computers.detail')
    const [openId, setOpenId] = useState<string | null>(null)
    const { workspace } = useSession()
    const machine = useThisComputer()
    // Until the desktop app says which computer this is, its row would pass for any other one.
    const askingTheApp = !machine && !!desktopShell('remoteComputer')
    const here = linkHere(machine, workspace?.id)
    const selected = list?.computers.find(computer => computer.id === openId)
    const header = selected
        ? {
              icon: osGlyph(selected.os),
              title: selected.name,
              description: (
                  <>
                      <ComputerHandle handle={selected.handle} />
                      {selected.linkedBy?.name ? ` · ${tDetail('linkedBy', { name: selected.linkedBy.name })}` : ''}
                  </>
              ),
              actions: <ComputerStatusBadge status={selected.status} jobs={selected.runningJobs} />,
              onBack: () => setOpenId(null),
              backLabel: t('title'),
          }
        : { icon: MonitorIcon, title: t('title'), description: t('description') }

    return (
        <>
            <DialogHeaderBar {...header} page={{ key: selected?.id ?? 'list', depth: selected ? 1 : 0 }} />
            <div className="flex min-h-0 flex-1 flex-col">
                <PanelSteps stepKey={selected?.id ?? 'list'} depth={selected ? 1 : 0}>
                    {selected ? (
                        <ComputerDetail computer={selected} machine={here?.computerId === selected.id ? machine : null} onOpenSettings={onOpenSettings} onOpenTerminal={onOpenTerminal} onBack={() => setOpenId(null)} onChanged={onChanged} />
                    ) : list === null || askingTheApp ? (
                        error ? <p className="p-4 text-sm text-destructive">{error}</p> : <ComputersSkeleton />
                    ) : (
                        <ComputerList list={list} machine={machine} hereId={here?.computerId ?? null} onOpen={setOpenId} onOpenSettings={onOpenSettings} onOpenTerminal={onOpenTerminal} onChanged={onChanged} />
                    )}
                </PanelSteps>
            </div>
        </>
    )
}

type ListProps = {
    list: ComputersList
    machine: DesktopRemoteComputerState | null
    hereId: string | null
    onOpen: (id: string) => void
    onOpenSettings: () => void
    onOpenTerminal?: OpenTerminal
    onChanged: () => Promise<void> | void
}

function ComputerList({ list, machine, hereId, onOpen, onOpenSettings, onOpenTerminal, onChanged }: ListProps) {
    const t = useTranslations('computers')
    const inDesktopApp = !!desktopShell('remoteComputer')
    const thisOne = list.computers.find(computer => computer.id === hereId)
    const others = list.computers.filter(computer => computer !== thisOne)
    const offered = machine && !hereId ? machine : null

    const machineRow = list.machineTerminal && onOpenTerminal && <MachineRow onOpenTerminal={onOpenTerminal} />

    if (list.computers.length === 0 && !inDesktopApp) {
        return (
            <PanelScroller className="space-y-6 p-4">
                {machineRow}
                <EmptyComputers />
            </PanelScroller>
        )
    }

    return (
        <PanelScroller className="space-y-6 p-4">
            {list.engine === 'needs-update' && <ComputerNote>{t('engineNeedsUpdate')}</ComputerNote>}
            {list.engine === 'unreachable' && <ComputerNote tone="neutral">{t('engineUnreachable')}</ComputerNote>}
            {machineRow}
            {(offered || thisOne) && (
                <PanelSection label={t('thisComputer.heading')}>
                    {offered && <ThisComputerLinkRow state={offered} onOpen={linkedAnywhere(offered) ? onOpenSettings : undefined} onLinked={onChanged} />}
                    {thisOne && <ComputerRow computer={thisOne} onClick={() => onOpen(thisOne.id)} />}
                </PanelSection>
            )}
            {others.length > 0 && (
                <PanelSection label={thisOne ? t('otherComputers') : t('linked')}>
                    <PanelList>
                        {others.map(computer => (
                            <ComputerRow key={computer.id} computer={computer} onClick={() => onOpen(computer.id)} />
                        ))}
                    </PanelList>
                </PanelSection>
            )}
            {list.computers.length === 0 && !offered && <EmptyComputers />}
            {!inDesktopApp && (
                <p className="flex flex-wrap items-center justify-center gap-x-1 text-xs text-muted-foreground">
                    {t('linkFromApp')}
                    <Button variant="link" size="xs" className="h-auto px-0" asChild>
                        <a href={landingUrl('/download')} target="_blank" rel="noopener noreferrer">
                            {t('getTheApp')}
                        </a>
                    </Button>
                </p>
            )}
        </PanelScroller>
    )
}

function hardwareOf(computer: ComputerItem): string | null {
    return computer.facts?.gpus?.[0] ?? computer.facts?.cpu ?? null
}

function ComputerRow({ computer, onClick }: { computer: ComputerItem; onClick: () => void }) {
    const t = useTranslations('computers')
    const locale = useLocale()
    const hardware = hardwareOf(computer)
    const description =
        computer.status === 'offline' ? (
            computer.lastSeenAt ? t('lastSeen', { when: shortRelativeTime(computer.lastSeenAt, locale) }) : t('neverConnected')
        ) : (
            <>
                <ComputerHandle handle={computer.handle} /> · {osLabel(computer.os)}
                {hardware ? ` · ${hardware}` : ''}
            </>
        )

    return <PanelRow onClick={onClick} leading={<OsTile os={computer.os} />} title={computer.name} description={description} actions={<RowStatus computer={computer} />} />
}

function RowStatus({ computer }: { computer: ComputerItem }) {
    return (
        <>
            <ComputerStatusBadge status={computer.status} jobs={computer.runningJobs} />
            <ChevronRightIcon className="ms-1 size-4 text-muted-foreground" />
        </>
    )
}

// The machine the coworkers live on: nothing to set here, only its terminal.
function MachineRow({ onOpenTerminal }: { onOpenTerminal: OpenTerminal }) {
    const t = useTranslations('computers')
    const title = t('computerSelect.workspaceMachine')
    return (
        <PanelList>
            <PanelRow leading={<OsTile os="linux" />} title={title} actions={<TerminalButton onClick={() => onOpenTerminal({ kind: 'machine' }, title)} />} />
        </PanelList>
    )
}

function TerminalButton({ onClick }: { onClick: () => void }) {
    const t = useTranslations('computers.terminal')
    return (
        <Button size="sm" variant="outline" onClick={onClick}>
            <TerminalIcon className="size-3.5" />
            {t('open')}
        </Button>
    )
}

function EmptyComputers() {
    const t = useTranslations('computers.empty')
    return (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-muted/50 px-3 py-8 text-center">
            <OsTile os="mac" />
            <div className="space-y-1">
                <p className="text-sm font-medium">{t('title')}</p>
                <p className="mx-auto max-w-xs text-xs text-muted-foreground">{t('body')}</p>
            </div>
            {!desktopShell('remoteComputer') && (
                <Button variant="outline" asChild>
                    <a href={landingUrl('/download')} target="_blank" rel="noopener noreferrer">
                        <DownloadIcon className="size-4" />
                        {t('getApp')}
                    </a>
                </Button>
            )}
        </div>
    )
}

function ComputersSkeleton() {
    return (
        <div className="space-y-2.5 p-4">
            <Skeleton className="h-3.5 w-16" />
            <SkeletonPanelRows rows={3} badge leading className="p-0" />
        </div>
    )
}

type DetailProps = {
    computer: ComputerItem
    // Set when it is the computer the app runs on.
    machine: DesktopRemoteComputerState | null
    onOpenSettings: () => void
    onOpenTerminal?: OpenTerminal
    onBack: () => void
    onChanged: () => Promise<void> | void
}

function ComputerDetail({ computer, machine, onOpenSettings, onOpenTerminal, onBack, onChanged }: DetailProps) {
    const t = useTranslations('computers')
    const tDetail = useTranslations('computers.detail')
    const locale = useLocale()
    const errorText = useErrorText()
    const [confirmRemove, setConfirmRemove] = useState(false)
    const [removing, setRemoving] = useState(false)
    const settings = computer.settings
    // What the person just picked, shown until the box's own answer is read back: after a failed
    // save the controls say what the computer follows, not what was clicked.
    const [picked, setPicked] = useState<RemoteComputerSettingsPatch>({})
    const mode: RemoteAccessMode = picked.mode ?? settings?.mode ?? 'remember'
    const unattended = picked.unattended ?? settings?.unattended ?? true
    const readOnly = !computer.canManage
    const coworkers = useCoworkerOptions()
    const approvals = picked.coworkers ?? settings?.coworkers ?? []
    const exclusions = picked.askAlways ?? settings?.askAlways ?? []
    const reason = readOnly ? t('managersOnly') : !settings ? t('settingsNeedEngine') : undefined
    const locked = readOnly || !settings

    const save = async (patch: RemoteComputerSettingsPatch) => {
        setPicked(current => ({ ...current, ...patch }))
        try {
            const res = await updateComputerSettingsAction(computer.id, patch)
            if (!res.ok) toast.error(errorText(res))
            await onChanged()
        } catch {
            // The request itself did not go through (offline, the hub restarting).
            toast.error(errorText({ code: 'generic' }))
        } finally {
            setPicked({})
        }
    }

    // A kept window or MCP launch goes from the list at once; it comes back only if the box refused to
    // take it off.
    const [removedGrants, setRemovedGrants] = useState<string[]>([])
    const removeKept = async (keptId: string, remove: (computerId: string, keptId: string) => ReturnType<typeof removeScreenGrantAction>) => {
        setRemovedGrants(current => [...current, keptId])
        const putBack = () => setRemovedGrants(current => current.filter(id => id !== keptId))
        try {
            const res = await remove(computer.id, keptId)
            if (!res.ok) {
                putBack()
                toast.error(errorText(res))
            }
            await onChanged()
        } catch {
            putBack()
            toast.error(errorText({ code: 'generic' }))
        }
    }

    const remove = async () => {
        setRemoving(true)
        const res = await unlinkComputerAction(computer.id)
        setRemoving(false)
        if (!res.ok) return toast.error(errorText(res))
        setConfirmRemove(false)
        onBack()
        await onChanged()
    }

    const facts = computer.facts
    const hardware = hardwareOf(computer)
    const screenGrants = activeScreenGrants(settings?.screenGrants ?? [], new Date()).filter(grant => !removedGrants.includes(grant.id))

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <PanelScroller className="space-y-6 p-4">
                {computer.status === 'offline' && <ComputerNote tone="neutral">{computer.lastSeenAt ? tDetail('offlineSince', { when: shortRelativeTime(computer.lastSeenAt, locale) }) : tDetail('neverConnected')}</ComputerNote>}
                {computer.status === 'paused' && <ComputerNote>{tDetail('paused')}</ComputerNote>}

                {onOpenTerminal && computer.canManage && computer.status !== 'offline' && computer.status !== 'paused' && (
                    <PanelList>
                        <PanelRow
                            icon={TerminalIcon}
                            title={t('terminal.open')}
                            description={computer.capabilities.includes('terminal') ? undefined : tDetail('terminalOff')}
                            actions={
                                canOpenTerminal(computer) && (
                                    <Button size="sm" variant="outline" onClick={() => onOpenTerminal({ kind: 'computer', computerId: computer.id }, computer.name)}>
                                        {tDetail('open')}
                                    </Button>
                                )
                            }
                        />
                    </PanelList>
                )}

                {machine && (
                    <PanelRow
                        icon={osGlyph(computer.os)}
                        title={tDetail('openSettings', { os: computer.os })}
                        description={tDetail('openSettingsHint')}
                        actions={
                            <Button size="sm" variant="outline" onClick={onOpenSettings}>
                                {tDetail('open')}
                            </Button>
                        }
                    />
                )}

                <ComputerJobs computerId={computer.id} online={computer.status !== 'offline'} />

                <PanelSection label={tDetail('approvals')}>
                    {settings ? (
                        <div className="space-y-4">
                            <PanelList>
                                <PanelRow
                                    icon={TerminalIcon}
                                    title={tDetail('commands')}
                                    description={t(`modes.${mode}.description`)}
                                    actions={
                                        <TooltipDisabledReason reason={reason}>
                                            <Select
                                                value={mode}
                                                onValueChange={value => void save({ mode: value as RemoteAccessMode })}
                                                disabled={locked}
                                            >
                                                <SelectTrigger size="sm" className="w-44 shrink-0" aria-label={tDetail('modeLabel')}>
                                                    <SelectValue>{t(`modes.${mode}.label`)}</SelectValue>
                                                </SelectTrigger>
                                                <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                                                    {remoteAccessModeSchema.options.map(value => (
                                                        <SelectItem key={value} value={value}>
                                                            <OptionWithDescription label={t(`modes.${value}.label`)} description={t(`modes.${value}.description`)} />
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </TooltipDisabledReason>
                                    }
                                />
                                <PanelToggle
                                    icon={MonitorIcon}
                                    title={tDetail('unattended')}
                                    description={tDetail('unattendedHint')}
                                    checked={unattended}
                                    onCheckedChange={value => void save({ unattended: value })}
                                    disabled={locked}
                                    disabledReason={reason}
                                />
                                {computer.admin && <RemoteAdminSetting computer={computer} admin={computer.admin} fullAccess={mode === 'full'} onChanged={onChanged} />}
                            </PanelList>
                            <div>
                                <CoworkerApprovals
                                    computerMode={mode}
                                    coworkers={coworkers}
                                    approvals={approvals}
                                    onApprovalsChange={coworkers => void save({ coworkers })}
                                    exclusions={exclusions}
                                    onExclusionsChange={askAlways => void save({ askAlways })}
                                    reason={reason}
                                />
                            </div>
                        </div>
                    ) : (
                        // What the box follows is unknown while it does not answer: no value is shown rather than a default.
                        <p className="text-xs text-muted-foreground">{t('settingsNeedEngine')}</p>
                    )}
                </PanelSection>

                {mode !== 'ask' && settings && (
                    <PanelSection label={tDetail('alwaysAllowed')}>
                        <div className="flex flex-wrap gap-1.5">
                            {settings.allowedPrograms.length === 0 && settings.allowedFolders.length === 0 && <p className="text-xs text-muted-foreground">{tDetail('nothingAllowed')}</p>}
                            {settings.allowedPrograms.map(program => (
                                <AllowedChip key={program} icon={TerminalIcon} label={program} reason={reason} warn={isInterpreterProgram(program)} onRemove={() => save({ allowedPrograms: settings.allowedPrograms.filter(item => item !== program) })} />
                            ))}
                            {settings.allowedFolders.map(folder => (
                                <AllowedChip key={folder} icon={FolderIcon} label={folder} reason={reason} onRemove={() => save({ allowedFolders: settings.allowedFolders.filter(item => item !== folder) })} />
                            ))}
                        </div>
                    </PanelSection>
                )}

                {(!machine || screenGrants.length > 0) && (
                    <PanelSection label={tDetail('screen')}>
                        {!machine && <p className="text-xs text-muted-foreground">{computer.capabilities.includes('screen') ? tDetail('screenOn') : tDetail('screenOff')}</p>}
                        {settings && <ScreenGrants grants={screenGrants.map(({ id, agentName, app, title, until }) => ({ id, coworker: agentName, app, title, until }))} reason={reason} onRemove={id => void removeKept(id, removeScreenGrantAction)} />}
                    </PanelSection>
                )}

                {settings && settings.mcpLaunches.some(launch => !removedGrants.includes(launch.id)) && (
                    <PanelSection label={tDetail('mcpLaunches.title')}>
                        <McpLaunches launches={settings.mcpLaunches.filter(launch => !removedGrants.includes(launch.id))} reason={reason} onRemove={id => void removeKept(id, removeMcpLaunchAction)} />
                    </PanelSection>
                )}

                {facts && (
                    <PanelSection label={tDetail('machine')}>
                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
                            <dt className="text-muted-foreground">{tDetail('system')}</dt>
                            <dd className="truncate">
                                {osLabel(facts.os)} {facts.osVersion}
                            </dd>
                            {hardware && (
                                <>
                                    <dt className="text-muted-foreground">{facts.gpus?.[0] ? tDetail('graphics') : tDetail('processor')}</dt>
                                    <dd className="truncate">{hardware}</dd>
                                </>
                            )}
                            {facts.memoryBytes !== undefined && (
                                <>
                                    <dt className="text-muted-foreground">{tDetail('memory')}</dt>
                                    <dd>{formatBytes(facts.memoryBytes, locale)}</dd>
                                </>
                            )}
                            <dt className="text-muted-foreground">{tDetail('folder')}</dt>
                            <dd className="truncate font-mono"><bdi dir="ltr">{facts.workDir}</bdi></dd>
                        </dl>
                        {facts.software && facts.software.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                                {facts.software.map(item => (
                                    <span key={item} className="rounded border bg-muted/30 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                        {item}
                                    </span>
                                ))}
                            </div>
                        )}
                    </PanelSection>
                )}
            </PanelScroller>

            {!machine && (
                <div className="border-t p-3">
                    <TooltipDisabledReason reason={readOnly ? t('managersOnly') : undefined}>
                        <Button variant="destructive" size="sm" disabled={readOnly} onClick={() => setConfirmRemove(true)}>
                            {tDetail('remove')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            )}
            <ConfirmDialog open={confirmRemove} onOpenChange={setConfirmRemove} title={tDetail('removeTitle', { name: computer.name })} description={tDetail('removeBody')} confirmLabel={tDetail('removeConfirm')} pending={removing} onConfirm={() => void remove()} />
        </div>
    )
}
