'use client'

import { Badge, PANEL_CARD, PANEL_CARD_INTERACTIVE } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { SyntheticEvent } from 'react'

import { ChevronDownIcon, LockIcon, UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { ClientCrew, clientBandStyle } from '../page/ClientBand'
import type { ConsoleTemplate } from '../types'
import { TemplateMenu, type TemplateActions } from './TemplateMenu'

export const CARD_GRID = 'grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 xl:grid-cols-3'

type TemplateCardProps = { template: ConsoleTemplate; held: WriteGuard } & TemplateActions

export function TemplateCard({ template, held, ...actions }: TemplateCardProps) {
    const t = useTranslations('organization.templates')
    const coworkers = template.coworkers.map(coworker => ({ ...coworker, status: 'idle' as const }))
    return (
        <article className={cn(PANEL_CARD, PANEL_CARD_INTERACTIVE, '@container relative flex h-full flex-col overflow-hidden')}>
            <div className="relative flex h-40 items-end justify-center overflow-hidden" style={clientBandStyle({ coworkers })}>
                <ClientCrew workspace={{ coworkers, coworkerCount: coworkers.length, status: 'active' }} />
                <div className="absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2">
                    <OfferedPill template={template} onClick={held.guard(() => actions.onReach(template))} />
                    <span className="rounded-lg bg-background/80 backdrop-blur-sm">
                        <TemplateMenu template={template} held={held} {...actions} />
                    </span>
                </div>
            </div>
            <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
                <div className="min-w-0 space-y-1">
                    <h2 className="text-sm leading-tight font-medium">
                        {/* The whole card opens the details; what sits on the band stays above it. */}
                        <button type="button" onClick={() => actions.onDetails(template)} className="block max-w-full truncate rounded-sm text-start outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
                            {template.name}
                        </button>
                    </h2>
                    <p className="line-clamp-2 min-h-8 text-xs leading-snug text-pretty text-muted-foreground">{template.description || t('noDescription')}</p>
                </div>
                <InstallLine template={template} />
            </div>
        </article>
    )
}

function OfferedPill({ template: { reach }, onClick }: { template: ConsoleTemplate; onClick: (event: SyntheticEvent) => void }) {
    const t = useTranslations('organization.templates.offered')
    const Icon = reach.kind === 'internal' ? LockIcon : UsersIcon
    return (
        <button
            type="button"
            onClick={onClick}
            className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full bg-background/80 px-2.5 text-xs leading-none font-medium whitespace-nowrap text-foreground shadow-xs ring-1 ring-black/5 backdrop-blur-sm transition-shadow duration-(--motion-fast) ease-standard outline-none hover:ring-black/15 focus-visible:ring-2 focus-visible:ring-ring dark:ring-white/10 dark:hover:ring-white/25"
        >
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate leading-normal">{reach.kind === 'chosen' ? t('chosen', { count: reach.workspaceIds.length }) : t(reach.kind)}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
    )
}

function InstallLine({ template: { installedIn, installs } }: { template: ConsoleTemplate }) {
    const t = useTranslations('organization.templates')
    const waiting = installs.filter(({ status }) => status === 'waiting').length
    const failed = installs.length - waiting
    return (
        <div className="mt-auto flex min-h-6 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
            <span>{t('installedIn', { count: installedIn.length })}</span>
            {waiting > 0 ? (
                <Badge size="xs" tone="cyan" animated>
                    {t('installing', { count: waiting })}
                </Badge>
            ) : (
                failed > 0 && (
                    <Badge size="xs" tone="orange">
                        {t('notInstalled', { count: failed })}
                    </Badge>
                )
            )}
        </div>
    )
}
