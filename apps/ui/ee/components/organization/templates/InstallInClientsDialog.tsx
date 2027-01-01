'use client'

import type { TemplateKeepOff } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { TemplateActivationChoice } from '@/components/templates/TemplateActivationChoice'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { DownloadIcon } from '@/lib/icons'

import { Search } from '../parts'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleResult, ConsoleTemplate, ConsoleWorkspace } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { canReceive } from './standing'

const SEARCH_ABOVE = 6

export type InstallInClients = (template: ConsoleTemplate, workspaceIds: number[], keepOff: TemplateKeepOff) => Promise<ConsoleResult>

type InstallInClientsProps = {
    template: ConsoleTemplate | null
    // The clients ticked when it opens: the ones a first try did not reach.
    preselected: number[]
    workspaces: ConsoleWorkspace[]
    onOpenChange: (open: boolean) => void
    onInstall: InstallInClients
}

export function InstallInClientsDialog({ template, onOpenChange, ...form }: InstallInClientsProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={!!template} onOpenChange={dialog.onOpenChange}>
            {/* Focus would land on the first client, which then reads as picked. */}
            <DialogContent className="sm:max-w-md" onOpenAutoFocus={event => event.preventDefault()}>
                {template && <InstallForm key={template.id} template={template} {...form} hold={dialog.hold} onClose={dialog.close} />}
            </DialogContent>
        </Dialog>
    )
}

type InstallFormProps = Omit<InstallInClientsProps, 'template' | 'onOpenChange'> & { template: ConsoleTemplate; hold: Hold; onClose: () => void }

function InstallForm({ template, preselected, workspaces, onInstall, hold, onClose }: InstallFormProps) {
    const t = useTranslations('organization.templates.installIn')
    const tCommon = useTranslations('common')
    const [ticked, setTicked] = useState(preselected)
    const [query, setQuery] = useState('')
    const [keepOff, setKeepOff] = useState<TemplateKeepOff>({})
    const [sending, setSending] = useState(false)

    const free = workspaces.filter(workspace => canReceive(template, workspace))
    const listed = [...free, ...workspaces.filter(workspace => !free.includes(workspace))]
    const needle = query.trim().toLowerCase()
    const shown = listed.filter(({ name }) => name.toLowerCase().includes(needle))
    // One that got it, or was put away, while the dialog was open is not sent.
    const picked = free.filter(({ id }) => ticked.includes(id)).map(({ id }) => id)
    const unticked = shown.filter(workspace => free.includes(workspace) && !picked.includes(workspace.id))

    const toggle = (id: number) => setTicked(current => (current.includes(id) ? current.filter(other => other !== id) : [...current, id]))

    const install = async () => {
        setSending(true)
        const result = await hold(() => onInstall(template, picked, keepOff))
        setSending(false)
        if (result.ok) onClose()
    }

    return (
        <>
            <DialogHeaderBar icon={DownloadIcon} title={t('title', { name: template.name })} description={t('description')} />
            <div className="flex flex-col gap-3">
                {workspaces.length > SEARCH_ABOVE && (
                    <div className="flex items-center gap-2">
                        <Search label={t('search')} value={query} onChange={setQuery} className="flex-1" />
                        {unticked.length > 0 && (
                            <Button variant="ghost" size="sm" disabled={sending} onClick={() => setTicked(current => [...current, ...unticked.map(({ id }) => id)])}>
                                {t('all')}
                            </Button>
                        )}
                    </div>
                )}
                {shown.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">{workspaces.length === 0 ? t('none') : t('noMatch')}</p>
                ) : (
                    <ScrollFade className="max-h-72 rounded-xl">
                        <PanelList>
                            {shown.map(workspace => (
                                <ClientRow key={workspace.id} workspace={workspace} template={template} checked={picked.includes(workspace.id)} disabled={sending} onToggle={() => toggle(workspace.id)} />
                            ))}
                        </PanelList>
                    </ScrollFade>
                )}
                {free.length > 0 && <TemplateActivationChoice value={keepOff} onChange={setKeepOff} />}
            </div>
            <DialogFooter>
                <Button variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button loading={sending} disabled={picked.length === 0} onClick={install}>
                    {t('submit', { count: picked.length })}
                </Button>
            </DialogFooter>
        </>
    )
}

function ClientRow({ workspace, template, checked, disabled, onToggle }: { workspace: ConsoleWorkspace; template: ConsoleTemplate; checked: boolean; disabled: boolean; onToggle: () => void }) {
    const t = useTranslations('organization')
    const { id, name, iconUrl, status } = workspace
    const last = template.installs.find(({ workspaceId }) => workspaceId === id)
    const row = { leading: <SquareLogo name={name} iconUrl={iconUrl} className="size-6 rounded-md" />, title: name }

    if (!canReceive(template, workspace)) {
        const why = template.installedIn.includes(id) ? t('templates.installIn.has') : last?.status === 'waiting' ? t('templates.installIn.underWay') : t(`status.${status}`)
        return <PanelRow {...row} description={last?.problem === 'partial' ? t('templates.problems.partial') : undefined} meta={<span className="text-xs text-muted-foreground">{why}</span>} />
    }
    return (
        <PanelRow
            {...row}
            description={last?.problem ? t(`templates.problems.${last.problem}`) : undefined}
            disabled={disabled}
            onClick={onToggle}
            actions={<Checkbox size="sm" aria-label={name} checked={checked} disabled={disabled} onClick={event => event.stopPropagation()} onCheckedChange={onToggle} />}
        />
    )
}
