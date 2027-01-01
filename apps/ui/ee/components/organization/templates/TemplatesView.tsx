'use client'

import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { PanelSection } from '@/components/ui/panel-list'
import { Library, PlusIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { Search } from '../parts'
import { TemplateReachDialog } from '../TemplateReach'
import type { ConsoleResult, ConsoleTemplate, ConsoleWorkspace, TemplateReach, WriteBlock } from '../types'
import { FirstTemplate, SavedNote } from './FirstTemplate'
import { InstallInClientsDialog, type InstallInClients } from './InstallInClientsDialog'
import { clientsWithOne, firstStepOf, hasCoworkers } from './standing'
import { CARD_GRID, TemplateCard } from './TemplateCard'
import { TemplateDetailsDialog, type TemplateTexts } from './TemplateDetailsDialog'
import type { TemplateActions } from './TemplateMenu'

const PAGE_SIZE = 12

type TemplatesViewProps = {
    templates: ConsoleTemplate[]
    workspaces: ConsoleWorkspace[]
    trial: boolean
    block: WriteBlock | null
    // The template saved a moment ago.
    savedName?: string | null
    openingClient?: boolean
    clientHref?: (workspaceId: number) => string
    onBrowse: () => void
    onNew: (from?: ConsoleWorkspace) => void
    onOpenClient: (client: ConsoleWorkspace) => void
    onSaveTexts: (template: ConsoleTemplate, texts: TemplateTexts) => Promise<ConsoleResult>
    onReachOpen?: (template: ConsoleTemplate) => void
    onReachChange: (template: ConsoleTemplate, reach: TemplateReach) => void
    onInstall: InstallInClients
    onRecapture: (template: ConsoleTemplate) => void
    onDelete: (template: ConsoleTemplate) => void
}

export function TemplatesView({ templates, workspaces, trial, block, savedName = null, openingClient = false, clientHref, onBrowse, onNew, onOpenClient, onSaveTexts, onReachOpen, onReachChange, onInstall, onRecapture, onDelete }: TemplatesViewProps) {
    const t = useTranslations('organization.templates')
    const held = useHeldBy(block)
    const [detailed, setDetailed] = useState<string | null>(null)
    const [reaching, setReaching] = useState<ConsoleTemplate | null>(null)
    const [installing, setInstalling] = useState<{ id: string; workspaceIds: number[] } | null>(null)

    // Read from the page: what a dialog shows follows the installs under way.
    const templateOf = (id?: string | null) => templates.find(template => template.id === id) ?? null

    const install = (template: ConsoleTemplate, workspaceIds: number[] = []) => {
        setDetailed(null)
        setInstalling({ id: template.id, workspaceIds })
    }

    const actions: TemplateActions = {
        onDetails: template => setDetailed(template.id),
        onInstall: template => install(template),
        onReach: template => {
            onReachOpen?.(template)
            setReaching(template)
        },
        onRecapture,
        onDelete,
    }

    return (
        <ConsolePage
            title={t('title')}
            lead={templates.length === 0 || trial ? t('lead.start') : t('lead.count', { count: templates.length, clients: clientsWithOne(templates) })}
            aside={
                <div className="flex gap-2 max-sm:w-full max-sm:flex-col">
                    <Button variant="outline" onClick={held.guard(onBrowse)}>
                        <Library />
                        {t('library.browse')}
                    </Button>
                    {templates.length > 0 && workspaces.some(hasCoworkers) && (
                        <Button onClick={held.guard(() => onNew())}>
                            <PlusIcon />
                            {t('new')}
                        </Button>
                    )}
                </div>
            }
        >
            {templates.length === 0 && <FirstTemplate step={firstStepOf(workspaces)} trial={trial} held={held} opening={openingClient} onSave={onNew} onOpenClient={onOpenClient} />}
            {trial && savedName && templates.some(({ name }) => name === savedName) && <SavedNote name={savedName} />}
            {templates.length > 0 && (
                <PanelSection label={t('yours.title')} description={t('yours.line')}>
                    <TemplateCards templates={templates} card={template => <TemplateCard template={template} held={held} {...actions} />} />
                </PanelSection>
            )}
            <TemplateDetailsDialog template={templateOf(detailed)} workspaces={workspaces} held={held} clientHref={clientHref} onOpenChange={open => !open && setDetailed(null)} onSave={onSaveTexts} onInstall={install} />
            <InstallInClientsDialog template={templateOf(installing?.id)} preselected={installing?.workspaceIds ?? []} workspaces={workspaces} onOpenChange={open => !open && setInstalling(null)} onInstall={onInstall} />
            <TemplateReachDialog template={reaching} workspaces={workspaces} onOpenChange={open => !open && setReaching(null)} onSave={reach => reaching && onReachChange(reaching, reach)} />
        </ConsolePage>
    )
}

function TemplateCards({ templates, card }: { templates: ConsoleTemplate[]; card: (template: ConsoleTemplate) => ReactNode }) {
    const t = useTranslations('organization.templates')
    const [query, setQuery] = useState('')
    const [limit, setLimit] = useState(PAGE_SIZE)
    const needle = query.trim().toLowerCase()
    const found = templates.filter(({ name, description }) => `${name}\n${description}`.toLowerCase().includes(needle))
    return (
        <div className="flex flex-col gap-4">
            {templates.length > PAGE_SIZE && <Search label={t('search')} value={query} onChange={setQuery} className="w-full sm:w-64" />}
            {found.length === 0 && <p className="py-16 text-center text-sm break-words text-muted-foreground">{t('noMatch', { query: query.trim() })}</p>}
            <AnimatedList appearOnMount={false} className={CARD_GRID}>
                {found.slice(0, limit).map(template => (
                    <AnimatedListItem key={template.id}>{card(template)}</AnimatedListItem>
                ))}
            </AnimatedList>
            {found.length > limit && (
                <Button variant="outline" className="self-center" onClick={() => setLimit(current => current + PAGE_SIZE)}>
                    {t('showMore')}
                </Button>
            )}
        </div>
    )
}
