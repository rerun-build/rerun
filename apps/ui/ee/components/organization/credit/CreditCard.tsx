'use client'

import { Badge, PANEL_CARD, PANEL_CARD_INTERACTIVE, Progress, type BadgeTone } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { ArrowLeftIcon, EllipsisIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { LOW_RUNWAY_DAYS, runwayDays } from '../console-alerts'
import { useMenuGuard } from '../frame/useMenuGuard'
import type { WriteGuard } from '../frame/WriteGuard'
import { wholeCredits } from '../input'
import { ClientCrew, clientBandStyle } from '../page/ClientBand'
import { LimitNote } from '../page/LimitNote'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleWorkspace } from '../types'
import { isOutOfCredits, standingOf } from './standing'
import { useCreditLine } from './useCreditLine'

const FULL_RUNWAY_DAYS = 45

// Why « Add credits » of this card did nothing, with the way out.
export type CardNote = { title: string; line?: string; action?: ReactNode }

type CreditCardProps = { workspace: ConsoleWorkspace; note: CardNote | null; held: WriteGuard; onAdd: () => void; onTakeBack: () => void }

export function CreditCard({ workspace, note, held, onAdd, onTakeBack }: CreditCardProps) {
    const t = useTranslations('organization.credit')
    const line = useCreditLine()(workspace)
    const { id, name, iconUrl } = workspace
    return (
        <article className={cn(PANEL_CARD, PANEL_CARD_INTERACTIVE, '@container relative flex h-full flex-col overflow-hidden')}>
            <div className="relative flex h-36 items-end justify-center overflow-hidden" style={clientBandStyle(workspace)}>
                <ClientCrew workspace={workspace} />
                <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-background/70 backdrop-blur-sm">
                        <StandingBadge workspace={workspace} />
                    </span>
                    <span className="relative z-10">
                        <CardMenu workspace={workspace} held={held} onTakeBack={onTakeBack} />
                    </span>
                </div>
            </div>
            <div className="flex flex-1 flex-col gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                    <SquareLogo name={name} iconUrl={iconUrl} />
                    <div className="min-w-0 flex-1 space-y-1">
                        <h2 className="flex text-sm leading-tight font-medium">
                            <Link href={consoleWorkspacePath(id)} className="min-w-0 truncate rounded-sm outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                                {name}
                            </Link>
                        </h2>
                        <p className={cn('line-clamp-2 text-xs leading-snug text-pretty tabular-nums', isOutOfCredits(workspace) ? 'text-destructive' : 'text-muted-foreground')}>{line}</p>
                    </div>
                </div>
                <div className="mt-auto flex flex-col gap-3">
                    <RunwayGauge workspace={workspace} />
                    <div className="relative z-10 flex flex-col">
                        <Button variant={standingOf(workspace) === 'needs' ? 'default' : 'outline'} className="w-full" onClick={held.guard(onAdd)}>
                            <PlusIcon />
                            {t('add')}
                        </Button>
                        <LimitNote shown={note !== null} title={note?.title ?? ''} line={note?.line} action={note?.action} className="mt-3 bg-background sm:flex-col sm:items-stretch sm:gap-3" />
                    </div>
                </div>
            </div>
        </article>
    )
}

function StandingBadge({ workspace }: { workspace: ConsoleWorkspace }) {
    const t = useTranslations('organization.credit.badge')
    const standing = standingOf(workspace)
    const word = isOutOfCredits(workspace) ? 'out' : standing === 'needs' ? 'low' : standing
    const tones: Record<typeof word, BadgeTone> = { out: 'red', low: 'orange', funded: 'green', ownAi: 'neutral' }
    return (
        <Badge size="sm" tone={tones[word]} glow={false} className="shrink-0">
            {t(word)}
        </Badge>
    )
}

function CardMenu({ workspace, held, onTakeBack }: { workspace: ConsoleWorkspace; held: WriteGuard; onTakeBack: () => void }) {
    const t = useTranslations('organization.credit')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    const canTakeBack = wholeCredits(workspace.creditMicros) >= 1
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button ref={trigger} variant="outline" size="icon-sm" aria-label={t('moreFor', { name: workspace.name })}>
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-48" onCloseAutoFocus={onCloseAutoFocus}>
                <DropdownMenuItem asChild inset={canTakeBack || undefined}>
                    <Link href={consoleWorkspacePath(workspace.id)}>{t('details')}</Link>
                </DropdownMenuItem>
                {canTakeBack && (
                    <DropdownMenuItem onSelect={onSelect(onTakeBack)}>
                        <ArrowLeftIcon />
                        {t('takeBackCredits')}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// How long its credits last, full at 45 days. An empty track on its own AI: there is nothing to run out of.
function RunwayGauge({ workspace }: { workspace: ConsoleWorkspace }) {
    const t = useTranslations('organization.credit')
    if (standingOf(workspace) === 'ownAi') return <span aria-hidden className="block h-1 rounded-full bg-foreground/5" />
    const out = isOutOfCredits(workspace)
    const days = runwayDays(workspace)
    const value = out ? 0 : days === null ? 100 : (days / FULL_RUNWAY_DAYS) * 100
    return <Progress value={value} size="sm" tone={out ? 'destructive' : days !== null && days < LOW_RUNWAY_DAYS ? 'warning' : 'brand'} label={t('gauge', { name: workspace.name })} />
}
