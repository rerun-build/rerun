'use client'

import type { TemplateKeepOff } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { TemplateActivationChoice } from '@/components/templates/TemplateActivationChoice'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PANEL_CARD, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Library } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { ConsoleTemplate } from './types'

export type PickableTemplate = Pick<ConsoleTemplate, 'id' | 'name' | 'description' | 'coworkers'>

// The agency's templates, ticked to be installed: in a new workspace, or in one that runs already.
export function TemplateChecklist({ templates, picked, onChange }: { templates: PickableTemplate[]; picked: string[]; onChange: (ids: string[]) => void }) {
    const t = useTranslations('organization.templates')
    const toggle = (id: string, on: boolean) => onChange(on ? [...picked, id] : picked.filter(other => other !== id))
    return (
        <ScrollFade className={cn('max-h-72 overflow-hidden', PANEL_CARD)}>
            <ul>
                {templates.map(template => {
                    const id = `template-${template.id}`
                    return (
                        <li key={template.id} className="group/row">
                            <label htmlFor={id} className={cn('flex cursor-pointer ps-4', PANEL_ROW_HOVER)}>
                                <span className={cn('flex min-w-0 flex-1 items-center gap-3 py-2.5 pe-4', PANEL_ROW_SEPARATOR)}>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium">{template.name}</span>
                                        <span className="block truncate text-xs text-muted-foreground">{t('coworkers', { count: template.coworkers.length })}</span>
                                    </span>
                                    <Checkbox id={id} size="sm" checked={picked.includes(template.id)} onCheckedChange={on => toggle(template.id, on === true)} />
                                </span>
                            </label>
                        </li>
                    )
                })}
            </ul>
        </ScrollFade>
    )
}

type InstallTemplatesDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    workspaceName: string
    templates: PickableTemplate[]
    onInstall: (templateIds: string[], keepOff: TemplateKeepOff) => void
}

export function InstallTemplatesDialog({ open, onOpenChange, workspaceName, templates, onInstall }: InstallTemplatesDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">{open && <InstallForm workspaceName={workspaceName} templates={templates} onInstall={onInstall} onClose={() => onOpenChange(false)} />}</DialogContent>
        </Dialog>
    )
}

function InstallForm({ workspaceName, templates, onInstall, onClose }: Omit<InstallTemplatesDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
    const t = useTranslations('organization.templates.install')
    const tCommon = useTranslations('common')
    const [picked, setPicked] = useState<string[]>([])
    const [keepOff, setKeepOff] = useState<TemplateKeepOff>({})
    return (
        <>
            <DialogHeaderBar icon={Library} title={t('title', { name: workspaceName })} description={t('description')} />
            <TemplateChecklist templates={templates} picked={picked} onChange={setPicked} />
            <TemplateActivationChoice value={keepOff} onChange={setKeepOff} />
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button
                    disabled={picked.length === 0}
                    onClick={() => {
                        onInstall(picked, keepOff)
                        onClose()
                    }}
                >
                    {t('submit', { count: picked.length })}
                </Button>
            </DialogFooter>
        </>
    )
}
