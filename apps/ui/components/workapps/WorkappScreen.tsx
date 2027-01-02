'use client'

import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { SHELL_SURFACE } from '@/components/workspace-view/shell-surface'
import { ChevronLeftIcon, PanelRightIcon, RotateCwIcon, SlidersHorizontalIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WorkappIcon } from './WorkappIcon'
import type { Workapp } from './types'

export type WorkappSide = 'chat' | 'settings' | null

type WorkappScreenProps = {
    workapp: Workapp
    // The Workapp itself: its frame on its own origin.
    children: ReactNode
    // What sits beside it: the chat of the coworker that last worked on it, or its settings.
    side: WorkappSide
    onSideChange: (side: WorkappSide) => void
    chat: ReactNode
    settings: ReactNode
    onReload: () => void
    // Where the person came from, on a screen too narrow to keep it beside the Workapp.
    onBack?: () => void
}

/**
 * A Workapp open in the workspace: its name and its actions on one line, the Workapp on the work surface, and
 * beside it the chat of the coworker that built it. Narrow, the side takes the whole surface.
 */
export function WorkappScreen({ workapp, children, side, onSideChange, chat, settings, onReload, onBack }: WorkappScreenProps) {
    const t = useTranslations('workapps.screen')
    const toggle = (target: Exclude<WorkappSide, null>) => onSideChange(side === target ? null : target)
    return (
        <section aria-label={workapp.name} className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 ps-2 pe-3">
                {onBack && (
                    <Button variant="ghost" size="icon-sm" aria-label={t('back')} onClick={onBack} className="rtl:rotate-180">
                        <ChevronLeftIcon />
                    </Button>
                )}
                <WorkappIcon workapp={workapp} size="sm" />
                <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{workapp.name}</h1>
                <BarAction label={t('reload')} onClick={onReload}>
                    <RotateCwIcon />
                </BarAction>
                <BarAction label={t('settings')} active={side === 'settings'} onClick={() => toggle('settings')}>
                    <SlidersHorizontalIcon />
                </BarAction>
                <BarAction label={side === 'chat' ? t('hideChat') : t('showChat')} active={side === 'chat'} onClick={() => toggle('chat')}>
                    <PanelRightIcon className="rtl:-scale-x-100" />
                </BarAction>
            </header>
            <div className="flex min-h-0 flex-1 gap-2 pe-2 pb-2 ps-0.5 @max-2xl:ps-2">
                <div className={cn('relative min-w-0 flex-1', SHELL_SURFACE, side && '@max-2xl:hidden')}>{children}</div>
                <Appear preset="widen" show={side !== null} initial={false} className="flex min-h-0 shrink-0 @max-2xl:w-full @max-2xl:flex-1">
                    <aside className={cn('flex min-h-0 w-[23rem] flex-col @max-2xl:w-full', SHELL_SURFACE)}>{side === 'settings' ? settings : chat}</aside>
                </Appear>
            </div>
        </section>
    )
}

function BarAction({ label, active = false, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <TooltipLabeled label={label}>
            <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={active} onClick={onClick} className={cn(active ? 'text-foreground' : 'text-muted-foreground')}>
                {children}
            </Button>
        </TooltipLabeled>
    )
}
