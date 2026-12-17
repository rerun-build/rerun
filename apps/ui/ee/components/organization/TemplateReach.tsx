'use client'

import { ChoiceCards } from '@rerun/ui/forms'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PANEL_CARD, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { Search } from './parts'
import { SquareLogo } from './SquareLogo'
import type { ConsoleWorkspace, TemplateReach, TemplateReachKind } from './types'

const KINDS: TemplateReachKind[] = ['internal', 'all', 'chosen']

type ReachWorkspace = Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl'>

export function useReachLabel() {
    const t = useTranslations('organization.templates.reach')
    return (reach: TemplateReach) => (reach.kind === 'chosen' ? t('chosenCount', { count: reach.workspaceIds.length }) : t(`${reach.kind}.label`))
}

type ReachOption = { value: TemplateReachKind; label: string; summary: string }

type TemplateReachEditorProps = {
    value: TemplateReach
    onChange: (reach: TemplateReach) => void
    workspaces: ReachWorkspace[]
    disabled?: boolean
    // The kinds offered and their words, when they are not a template's.
    options?: ReachOption[]
    label?: string
}

// The three cards stacked: the editor lives in a narrow dialog.
export function TemplateReachEditor({ value, onChange, workspaces, disabled = false, options, label }: TemplateReachEditorProps) {
    const t = useTranslations('organization.templates.reach')
    const chosen = value.kind === 'chosen' ? value.workspaceIds : []
    // Kept while another kind is picked, so going back to a list gives it back as it was.
    const [lastChosen, setLastChosen] = useState(chosen)

    const pickKind = (kind: TemplateReachKind) => {
        if (value.kind === 'chosen') setLastChosen(value.workspaceIds)
        onChange(kind === 'chosen' ? { kind, workspaceIds: value.kind === 'chosen' ? value.workspaceIds : lastChosen } : { kind })
    }

    return (
        <div className="space-y-3">
            <ChoiceCards label={label ?? t('label')} value={value.kind} onChange={pickKind} disabled={disabled} options={options ?? KINDS.map(kind => ({ value: kind, label: t(`${kind}.label`), summary: t(`${kind}.summary`) }))} className="sm:grid-flow-row" />
            {value.kind === 'chosen' && <WorkspaceChecklist workspaces={workspaces} picked={chosen} disabled={disabled} onChange={workspaceIds => onChange({ kind: 'chosen', workspaceIds })} />}
        </div>
    )
}

function WorkspaceChecklist({ workspaces, picked, disabled, onChange }: { workspaces: ReachWorkspace[]; picked: number[]; disabled: boolean; onChange: (ids: number[]) => void }) {
    const t = useTranslations('organization.templates.reach')
    const [query, setQuery] = useState('')
    const shown = workspaces.filter(workspace => workspace.name.toLowerCase().includes(query.trim().toLowerCase()))
    const toggle = (id: number, on: boolean) => onChange(on ? [...picked, id] : picked.filter(other => other !== id))

    return (
        <div className={cn('overflow-hidden', PANEL_CARD)}>
            {workspaces.length > 6 && (
                <div className="border-b border-border/60 p-2">
                    <Search label={t('search')} value={query} onChange={setQuery} />
                </div>
            )}
            <ScrollFade className="max-h-60">
                <ul>
                    {shown.map(workspace => {
                        const id = `reach-${workspace.id}`
                        return (
                            <li key={workspace.id} className="group/row">
                                <label htmlFor={id} className={cn('flex cursor-pointer items-center gap-3 ps-4', PANEL_ROW_HOVER)}>
                                    <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className="size-6 rounded-md" />
                                    <span className={cn('flex min-w-0 flex-1 items-center gap-3 py-2 pe-4', PANEL_ROW_SEPARATOR)}>
                                        <span className="min-w-0 flex-1 truncate text-sm">{workspace.name}</span>
                                        <Checkbox id={id} size="sm" disabled={disabled} checked={picked.includes(workspace.id)} onCheckedChange={on => toggle(workspace.id, on === true)} />
                                    </span>
                                </label>
                            </li>
                        )
                    })}
                    {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{t('noMatch')}</li>}
                </ul>
            </ScrollFade>
        </div>
    )
}

type TemplateReachDialogProps = {
    template: { name: string; reach: TemplateReach } | null
    workspaces: ReachWorkspace[]
    onOpenChange: (open: boolean) => void
    onSave: (reach: TemplateReach) => void
}

export function TemplateReachDialog({ template, workspaces, onOpenChange, onSave }: TemplateReachDialogProps) {
    return (
        <Dialog open={!!template} onOpenChange={onOpenChange}>
            {/* Focus would land on the first card, which then reads as picked. */}
            <DialogContent className="sm:max-w-md" onOpenAutoFocus={event => event.preventDefault()}>
                {template && <ReachForm key={template.name} template={template} workspaces={workspaces} onClose={() => onOpenChange(false)} onSave={onSave} />}
            </DialogContent>
        </Dialog>
    )
}

function ReachForm({ template, workspaces, onClose, onSave }: { template: { name: string; reach: TemplateReach }; workspaces: ReachWorkspace[]; onClose: () => void; onSave: (reach: TemplateReach) => void }) {
    const t = useTranslations('organization.templates.reach')
    const tCommon = useTranslations('common')
    const [reach, setReach] = useState(template.reach)
    const empty = reach.kind === 'chosen' && reach.workspaceIds.length === 0
    return (
        <>
            <DialogHeaderBar icon={UsersIcon} title={t('dialogTitle', { name: template.name })} description={t('dialogDescription')} />
            <TemplateReachEditor value={reach} onChange={setReach} workspaces={workspaces} />
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button
                    disabled={empty}
                    onClick={() => {
                        onSave(reach)
                        onClose()
                    }}
                >
                    {tCommon('save')}
                </Button>
            </DialogFooter>
        </>
    )
}
