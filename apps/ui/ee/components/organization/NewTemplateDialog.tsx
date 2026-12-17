'use client'

import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PANEL_CARD, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { Textarea } from '@/components/ui/textarea'
import { Library } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { SquareLogo } from './SquareLogo'
import type { ConsoleWorkspace } from './types'

export type NewTemplate = { name: string; description: string; workspaceId: number }

type NewTemplateDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    // The ones with coworkers to capture.
    workspaces: Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl' | 'coworkerCount'>[]
    // Goes on to the capture: the coworkers of that workspace, then what each one brings.
    onContinue: (template: NewTemplate) => void
}

export function NewTemplateDialog({ open, onOpenChange, workspaces, onContinue }: NewTemplateDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">{open && <NewTemplateForm workspaces={workspaces} onContinue={onContinue} onClose={() => onOpenChange(false)} />}</DialogContent>
        </Dialog>
    )
}

function NewTemplateForm({ workspaces, onContinue, onClose }: Omit<NewTemplateDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
    const t = useTranslations('organization.templates.create')
    const tCommon = useTranslations('common')
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [workspaceId, setWorkspaceId] = useState<number | null>(workspaces.length === 1 ? workspaces[0].id : null)
    const ready = !!name.trim() && workspaceId !== null

    const submit = (event: FormEvent) => {
        event.preventDefault()
        if (ready) onContinue({ name: name.trim(), description: description.trim(), workspaceId })
    }

    return (
        <form onSubmit={submit} className="contents">
            <DialogHeaderBar icon={Library} title={t('title')} description={t('description')} />
            <div className="space-y-4">
                <Field label={t('name')} htmlFor="template-name">
                    <Input id="template-name" autoFocus required placeholder={t('namePlaceholder')} value={name} onChange={event => setName(event.target.value)} />
                </Field>
                <Field label={t('summary')} htmlFor="template-summary" optional>
                    <Textarea id="template-summary" rows={2} placeholder={t('summaryPlaceholder')} value={description} onChange={event => setDescription(event.target.value)} />
                </Field>
                <Field label={t('source')}>
                    <div className={cn('overflow-hidden', PANEL_CARD)}>
                        <ScrollFade className="max-h-52">
                            <div role="radiogroup" aria-label={t('source')}>
                                {workspaces.map(workspace => {
                                    const picked = workspace.id === workspaceId
                                    return (
                                        <button key={workspace.id} type="button" role="radio" aria-checked={picked} onClick={() => setWorkspaceId(workspace.id)} className={cn('group/row flex w-full items-center gap-3 ps-4 text-start', PANEL_ROW_HOVER)}>
                                            <SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className="size-6 rounded-md" />
                                            <span className={cn('flex min-w-0 flex-1 items-center gap-3 py-2 pe-4', PANEL_ROW_SEPARATOR)}>
                                                <span className="min-w-0 flex-1 truncate text-sm">{workspace.name}</span>
                                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t('coworkers', { count: workspace.coworkerCount })}</span>
                                                <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-border', picked && 'ring-brand')}>
                                                    {picked && <span className="size-2 rounded-full bg-brand" />}
                                                </span>
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </ScrollFade>
                    </div>
                </Field>
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" disabled={!ready}>
                    {t('continue')}
                </Button>
            </DialogFooter>
        </form>
    )
}
