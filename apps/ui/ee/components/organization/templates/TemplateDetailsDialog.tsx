'use client'

import { longDate } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { BuddyLooksProvider, type BuddyLook } from '@rerun/ui/iso-grid'
import { ScrollFade } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useMemo, useState, type FormEvent } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelSection } from '@/components/ui/panel-list'
import { Textarea } from '@/components/ui/textarea'
import { DownloadIcon, Library } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import type { ConsoleResult, ConsoleTemplate, ConsoleWorkspace } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { TemplateClients } from './TemplateClients'

const FORM_ID = 'template-details'
const NAME_MAX = 50
const DESCRIPTION_MAX = 500

export type TemplateTexts = { name: string; description: string }

type TemplateDetailsProps = {
    template: ConsoleTemplate | null
    workspaces: ConsoleWorkspace[]
    held: WriteGuard
    clientHref?: (workspaceId: number) => string
    onOpenChange: (open: boolean) => void
    onSave: (template: ConsoleTemplate, texts: TemplateTexts) => Promise<ConsoleResult>
    // Goes on to the choice of the clients, these ones ticked.
    onInstall: (template: ConsoleTemplate, workspaceIds?: number[]) => void
}

export function TemplateDetailsDialog({ template, onOpenChange, ...details }: TemplateDetailsProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={!!template} onOpenChange={dialog.onOpenChange}>
            <PanelDialogContent className="sm:max-w-xl">{template && <TemplateDetails key={template.id} template={template} {...details} hold={dialog.hold} />}</PanelDialogContent>
        </Dialog>
    )
}

function TemplateDetails({ template, workspaces, held, clientHref, onSave, onInstall, hold }: Omit<TemplateDetailsProps, 'template' | 'onOpenChange'> & { template: ConsoleTemplate; hold: Hold }) {
    const t = useTranslations('organization.templates')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const [name, setName] = useState(template.name)
    const [description, setDescription] = useState(template.description)
    const [saving, setSaving] = useState(false)
    const texts = { name: name.trim(), description: description.trim() }
    const changed = texts.name !== template.name || texts.description !== template.description

    const date = longDate(template.capturedAt, locale)
    const origin = template.originTemplateId ? t('detail.library') : template.source ? t('detail.captured', { name: template.source.name, date }) : t('detail.capturedGone', { date })

    const save = async (event: FormEvent) => {
        event.preventDefault()
        if (!changed || !texts.name || saving) return
        setSaving(true)
        await hold(() => onSave(template, texts))
        setSaving(false)
    }

    return (
        <>
            <DialogHeaderBar icon={Library} title={template.name} description={origin} />
            <ScrollFade className="min-h-0 flex-1" contentClassName="flex flex-col gap-6 p-4">
                <form id={FORM_ID} onSubmit={save} className="space-y-4">
                    <Field label={t('detail.name')} htmlFor="template-detail-name">
                        <Input id="template-detail-name" required maxLength={NAME_MAX} value={name} onChange={event => setName(event.target.value)} {...held.field} />
                    </Field>
                    <Field label={t('detail.description')} htmlFor="template-detail-description" optional>
                        <Textarea id="template-detail-description" rows={2} maxLength={DESCRIPTION_MAX} value={description} onChange={event => setDescription(event.target.value)} {...held.field} />
                    </Field>
                </form>
                <PanelSection label={t('detail.coworkers')}>
                    <Coworkers coworkers={template.coworkers} />
                </PanelSection>
                <PanelSection label={t('detail.clients')} description={t('installedIn', { count: template.installedIn.length })}>
                    <TemplateClients template={template} workspaces={workspaces} held={held} clientHref={clientHref} onRetry={workspaceId => onInstall(template, [workspaceId])} />
                </PanelSection>
            </ScrollFade>
            <DialogFooter className="mx-0 mb-0 shrink-0">
                <Button variant="outline" disabled={saving} onClick={held.guard(() => onInstall(template))}>
                    <DownloadIcon />
                    {t('installIn.action')}
                </Button>
                {changed && (
                    <Button type="submit" form={FORM_ID} loading={saving} disabled={!texts.name}>
                        {tCommon('save')}
                    </Button>
                )}
            </DialogFooter>
        </>
    )
}

function Coworkers({ coworkers }: Pick<ConsoleTemplate, 'coworkers'>) {
    const looks = useMemo(() => new Map<string, BuddyLook>(coworkers.flatMap(({ id, look }) => (look ? [[id, look] as const] : []))), [coworkers])
    return (
        <BuddyLooksProvider looks={looks}>
            <ul className="flex flex-wrap gap-2">
                {coworkers.map(({ id, name }) => (
                    <li key={id} className="flex max-w-full min-w-0 items-center gap-2 rounded-lg bg-muted/50 py-1.5 ps-1.5 pe-3 text-sm">
                        <CoworkerFace agentId={id} size={28} />
                        <span className="truncate">{name}</span>
                    </li>
                ))}
            </ul>
        </BuddyLooksProvider>
    )
}
