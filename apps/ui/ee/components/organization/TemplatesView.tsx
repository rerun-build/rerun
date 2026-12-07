'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CameraIcon, ChevronDownIcon, EllipsisIcon, Library, LockIcon, PlusIcon, Trash2Icon, UsersIcon } from '@/lib/icons'

import { CoworkersBoard, Heading, Page } from './parts'
import { TemplateReachDialog, useReachLabel } from './TemplateReach'
import type { ConsoleTemplate, ConsoleWorkspace, TemplateReach, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'

const GRID = 'grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3'

type TemplatesViewProps = {
    templates: ConsoleTemplate[]
    workspaces: Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl'>[]
    block: WriteBlock | null
    onNew: () => void
    onReachChange: (template: ConsoleTemplate, reach: TemplateReach) => void
    onRecapture: (template: ConsoleTemplate) => void
    onDelete: (template: ConsoleTemplate) => void
}

export function TemplatesView(props: TemplatesViewProps) {
    const { templates, block, onNew } = props
    const t = useTranslations('organization.templates')
    const reason = useBlockReason(block)
    const [editing, setEditing] = useState<ConsoleTemplate | null>(null)

    const newButton = (
        <TooltipDisabledReason reason={reason}>
            <Button disabled={!!reason} onClick={onNew}>
                <PlusIcon />
                {t('new')}
            </Button>
        </TooltipDisabledReason>
    )

    const shared = { ...props, reason, onEditReach: setEditing }

    return (
        <Page>
            <div className="space-y-8">
                <Heading title={t('title')} meta={templates.length > 0 ? templates.length : undefined} actions={templates.length > 0 && newButton} />
                {templates.length === 0 ? <EmptyState icon={Library} title={t('empty.title')} description={t('empty.description')} action={newButton} className="py-20" /> : <Gallery {...shared} />}
            </div>
            <TemplateReachDialog template={editing} workspaces={props.workspaces} onOpenChange={open => !open && setEditing(null)} onSave={reach => editing && props.onReachChange(editing, reach)} />
        </Page>
    )
}

type LayoutProps = TemplatesViewProps & { reason?: string; onEditReach: (template: ConsoleTemplate) => void }

function Gallery({ templates, reason, onEditReach, onRecapture, onDelete }: LayoutProps) {
    const t = useTranslations('organization.templates')
    return (
        <div className={GRID}>
            {templates.map(template => (
                <article key={template.id} className="flex min-w-0 flex-col">
                    <CoworkersBoard coworkers={template.coworkers} label={t('board', { name: template.name, count: template.coworkers.length })} className="h-44 rounded-2xl ring-1 ring-border" />
                    <div className="mt-4 flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-base font-medium tracking-tight">{template.name}</h2>
                            <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted-foreground">{template.description || t('noDescription')}</p>
                        </div>
                        <TemplateMenu template={template} reason={reason} onRecapture={onRecapture} onDelete={onDelete} />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                        <ReachButton template={template} reason={reason} size="sm" onClick={() => onEditReach(template)} />
                        <Installs count={template.installCount} />
                    </div>
                </article>
            ))}
        </div>
    )
}

function Installs({ count }: { count: number }) {
    const t = useTranslations('organization.templates')
    return <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t('installs', { count })}</span>
}

function ReachButton({ template, reason, size = 'default', onClick }: { template: ConsoleTemplate; reason?: string; size?: 'default' | 'sm'; onClick: () => void }) {
    const reachLabel = useReachLabel()
    const Icon = template.reach.kind === 'internal' ? LockIcon : UsersIcon
    return (
        <TooltipDisabledReason reason={reason}>
            <Button variant="outline" size={size} disabled={!!reason} onClick={onClick} className="max-w-56">
                <Icon />
                <span className="truncate">{reachLabel(template.reach)}</span>
                <ChevronDownIcon className="text-muted-foreground" />
            </Button>
        </TooltipDisabledReason>
    )
}

function TemplateMenu({ template, reason, onRecapture, onDelete }: { template: ConsoleTemplate; reason?: string; onRecapture: (template: ConsoleTemplate) => void; onDelete: (template: ConsoleTemplate) => void }) {
    const t = useTranslations('organization.templates')
    const [confirming, setConfirming] = useState(false)
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label={t('menu', { name: template.name })} className="shrink-0 text-muted-foreground">
                        <EllipsisIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <TooltipDisabledReason reason={reason ?? (template.source ? undefined : t('recaptureGone'))} side="left" className="flex w-full">
                        <DropdownMenuItem disabled={!!reason || !template.source} onSelect={() => onRecapture(template)} className="w-full">
                            <CameraIcon />
                            {t('recapture')}
                        </DropdownMenuItem>
                    </TooltipDisabledReason>
                    <DropdownMenuSeparator />
                    <TooltipDisabledReason reason={reason} side="left" className="flex w-full">
                        <DropdownMenuItem variant="destructive" disabled={!!reason} onSelect={() => setConfirming(true)} className="w-full">
                            <Trash2Icon />
                            {t('delete')}
                        </DropdownMenuItem>
                    </TooltipDisabledReason>
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={t('deleteConfirm.title', { name: template.name })} description={t('deleteConfirm.description')} confirmLabel={t('deleteConfirm.confirm')} confirmVariant="destructive" onConfirm={() => onDelete(template)} />
        </>
    )
}

export function TemplatesSkeleton() {
    const t = useTranslations('organization.templates')
    return (
        <Page>
            <div className="space-y-8">
                <Heading title={t('title')} />
                <div className={GRID}>
                    {[0, 1, 2].map(card => (
                        <div key={card} className="flex flex-col">
                            <Skeleton className="h-44 rounded-2xl" />
                            <Skeleton className="mt-4 h-5 w-40" />
                            <Skeleton className="mt-2 h-4 w-full" />
                            <Skeleton className="mt-3 h-8 w-32 rounded-lg" />
                        </div>
                    ))}
                </div>
            </div>
        </Page>
    )
}
