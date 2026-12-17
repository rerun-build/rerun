'use client'

import { APPROVAL_DURATIONS, expiryOf, isFolderRule, isLive, newApproval, type ApprovalDuration, remoteAccessModeSchema, type RemoteAccessMode, type RemoteCoworkerApproval } from '@rerun/contracts'
import { shortUntil } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { CoworkerAvatar } from '@/components/notifications/settings/CoworkerRules'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { PANEL_CARD, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { CoworkerOption } from '@/hooks/useCoworkerOptions'
import { CalendarClock, ChevronDownIcon, FolderIcon, Plus, TerminalIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AllowedChip } from './ComputerBits'

type CoworkerApprovalsProps = {
    computerMode: RemoteAccessMode
    coworkers: CoworkerOption[]
    approvals: RemoteCoworkerApproval[]
    onApprovalsChange: (approvals: RemoteCoworkerApproval[]) => void
    exclusions: string[]
    onExclusionsChange: (exclusions: string[]) => void
    // Why nothing can be changed here, shown on every disabled control.
    reason?: string
}

// The coworkers that run commands on this computer with a mode of their own, for a while or until
// changed; every other one follows the computer's.
export function CoworkerApprovals({ computerMode, coworkers, approvals, onApprovalsChange, exclusions, onExclusionsChange, reason }: CoworkerApprovalsProps) {
    const t = useTranslations('computers.detail.coworkers')
    const tModes = useTranslations('computers.modes')
    const [adding, setAdding] = useState(false)
    const listed = approvals.filter(approval => coworkers.some(c => c.id === approval.agentId))
    const nothingToAdd = listed.length === coworkers.length
    const set = (agentId: string, patch: Partial<RemoteCoworkerApproval> | null) =>
        onApprovalsChange(patch === null ? approvals.filter(a => a.agentId !== agentId) : approvals.map(a => (a.agentId === agentId ? { ...a, ...patch } : a)))
    const pickerOptions = coworkers.filter(c => !listed.some(a => a.agentId === c.id)).map(c => ({ value: c.id, label: c.name, keywords: [c.name], leading: <CoworkerAvatar id={c.id} size={16} /> }))

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm">{t('title')}</p>
                    <p className="text-xs text-muted-foreground">{t('everyoneElse', { mode: tModes(`${computerMode}.label`) })}</p>
                </div>
                <TooltipDisabledReason reason={reason ?? (nothingToAdd ? t('allListed') : undefined)}>
                    <Button variant="ghost" size="sm" disabled={!!reason || nothingToAdd} aria-expanded={adding} onClick={() => setAdding(open => !open)}>
                        <Plus />
                        {t('add')}
                    </Button>
                </TooltipDisabledReason>
            </div>
            {adding && (
                <Combobox
                    groups={[{ id: 'coworkers', options: pickerOptions }]}
                    value={undefined}
                    onChange={agentId => {
                        onApprovalsChange([...approvals, newApproval(agentId, computerMode)])
                        setAdding(false)
                    }}
                    placeholder={t('pick')}
                    className="w-full"
                />
            )}
            {listed.length > 0 && (
                <div className={cn('overflow-hidden', PANEL_CARD)}>
                    {listed.map(approval => {
                        const coworker = coworkers.find(c => c.id === approval.agentId)!
                        return (
                            <div key={approval.agentId} className="group/row flex items-start gap-3 ps-4">
                                <span className="flex h-12 shrink-0 items-center">
                                    <CoworkerAvatar id={coworker.id} />
                                </span>
                                <div className={cn('flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 py-2 pe-3', PANEL_ROW_SEPARATOR)}>
                                    <span className="flex min-h-8 min-w-0 flex-1 items-center truncate text-sm">{coworker.name}</span>
                                    <div className="flex w-full items-center gap-1 sm:ms-auto sm:w-auto">
                                        <ModeSelect value={approval.mode} onChange={mode => set(approval.agentId, { mode })} label={t('modeFor', { name: coworker.name })} reason={reason} />
                                        <DurationSelect expiresAt={approval.expiresAt} onChange={duration => set(approval.agentId, { expiresAt: expiryOf(duration) })} label={t('untilFor', { name: coworker.name })} reason={reason} />
                                        <TooltipDisabledReason reason={reason}>
                                            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" disabled={!!reason} aria-label={t('remove', { name: coworker.name })} onClick={() => set(approval.agentId, null)}>
                                                <XIcon />
                                            </Button>
                                        </TooltipDisabledReason>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
            {listed.some(a => a.mode !== 'ask' && isLive(a.expiresAt)) && <ExclusionsField exclusions={exclusions} onChange={onExclusionsChange} reason={reason} />}
        </div>
    )
}

function ModeSelect({ value, onChange, label, reason }: { value: RemoteAccessMode; onChange: (mode: RemoteAccessMode) => void; label: string; reason?: string }) {
    const t = useTranslations('computers.modes')
    return (
        <DropdownMenu>
            <TooltipDisabledReason reason={reason}>
                <DropdownMenuTrigger asChild disabled={!!reason}>
                    <Button variant="outline" size="sm" className="min-w-0 flex-[5] justify-between sm:w-44 sm:flex-none" aria-label={label}>
                        <span className="truncate">{t(`${value}.label`)}</span>
                        <ChevronDownIcon className="text-muted-foreground" />
                    </Button>
                </DropdownMenuTrigger>
            </TooltipDisabledReason>
            <DropdownMenuContent align="end" className={OPTION_LIST_CLASS}>
                <DropdownMenuRadioGroup value={value} onValueChange={next => onChange(next as RemoteAccessMode)}>
                    {remoteAccessModeSchema.options.map(mode => (
                        <DropdownMenuRadioItem key={mode} value={mode}>
                            <OptionWithDescription label={t(`${mode}.label`)} description={t(`${mode}.description`)} />
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// Says how long the coworker's mode still lasts, and sets it again from now.
function DurationSelect({ expiresAt, onChange, label, reason }: { expiresAt: string | null; onChange: (duration: ApprovalDuration) => void; label: string; reason?: string }) {
    const t = useTranslations('computers.detail.coworkers')
    const locale = useLocale()
    const live = isLive(expiresAt)
    const current = expiresAt === null ? t('noEnd') : live ? t('ends', { when: shortUntil(expiresAt, locale) }) : t('ended')
    return (
        <DropdownMenu>
            <TooltipDisabledReason reason={reason}>
                <DropdownMenuTrigger asChild disabled={!!reason}>
                    <Button variant="outline" size="sm" className={cn('min-w-0 flex-[4] justify-between sm:w-36 sm:flex-none', !live && 'text-warning')} aria-label={label}>
                        <span className="flex min-w-0 items-center gap-1.5">
                            <CalendarClock className="size-3.5 shrink-0" />
                            <span className="truncate">{current}</span>
                        </span>
                        <ChevronDownIcon className="text-muted-foreground" />
                    </Button>
                </DropdownMenuTrigger>
            </TooltipDisabledReason>
            <DropdownMenuContent align="end">
                {APPROVAL_DURATIONS.map(duration => (
                    <DropdownMenuItem key={duration} onSelect={() => onChange(duration)}>
                        {t(`durations.${duration}`)}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// What still asks whatever mode a coworker has: a program by its name, or a folder.
function ExclusionsField({ exclusions, onChange, reason }: { exclusions: string[]; onChange: (exclusions: string[]) => void; reason?: string }) {
    const t = useTranslations('computers.detail.coworkers')
    const [draft, setDraft] = useState('')
    const add = () => {
        const item = draft.trim()
        if (item && !exclusions.includes(item)) onChange([...exclusions, item])
        setDraft('')
    }
    return (
        <div className="space-y-2">
            <p className="text-sm">{t('exclusions')}</p>
            <div className="flex flex-wrap items-center gap-1.5">
                {exclusions.map(item => (
                    <AllowedChip key={item} icon={isFolderRule(item) ? FolderIcon : TerminalIcon} label={item} reason={reason} removeLabel={t('stopAsking', { label: item })} onRemove={() => onChange(exclusions.filter(other => other !== item))} />
                ))}
                <Input
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault()
                            add()
                        }
                    }}
                    onBlur={add}
                    disabled={!!reason}
                    placeholder={t('exclusionPlaceholder')}
                    aria-label={t('exclusionLabel')}
                    className="h-7 w-full min-w-40 flex-1 font-mono text-xs sm:w-auto"
                />
            </div>
        </div>
    )
}
