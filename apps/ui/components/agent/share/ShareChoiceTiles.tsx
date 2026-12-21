'use client'

import { BorderBeam } from '@rerun/ui'
import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { CoworkerShareCard } from '@/components/coworker-share/CoworkerShareCard'
import { colorOf } from '@/components/coworker-share/parts'
import { cardsOf, type CoworkerShareStats } from '@/lib/coworker-share/stats'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type ShareChoice = 'copy' | 'stats'

const CHOICES: ShareChoice[] = ['copy', 'stats']

// Two slim tiles, a small picture of what leaves and its name: the cards under them stay the one
// large thing of the dialog.
export function ShareChoiceTiles({ agentId, choice, onPick, stats }: { agentId: string; choice: ShareChoice; onPick: (choice: ShareChoice) => void; stats: CoworkerShareStats | null }) {
    const t = useTranslations('agent.shareAgentDialog')
    const pictures: Record<ShareChoice, ReactNode> = { copy: <MiniDuplicate agentId={agentId} />, stats: <MiniFan stats={stats} /> }
    return (
        <div className="grid grid-cols-2 gap-3">
            {CHOICES.map(key => {
                const on = key === choice
                return (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onPick(key)}
                        className={cn(
                            'group relative flex flex-col items-stretch gap-2.5 rounded-xl p-2 text-start transition-[background-color,box-shadow] duration-(--motion-fast) ease-standard sm:flex-row sm:items-center sm:gap-3.5 sm:pe-4',
                            on ? 'bg-background shadow-sm' : 'bg-muted/50 ring-1 ring-border/60 hover:bg-accent/40 hover:ring-muted-foreground',
                        )}
                    >
                        {on && <BorderBeam animated pattern="arcs" tone="white" glow />}
                        <span
                            className={cn('relative flex h-14 shrink-0 items-center justify-center overflow-hidden rounded-lg transition-opacity duration-(--motion-fast) ease-standard sm:w-24', !on && 'opacity-60 group-hover:opacity-100', key === 'stats' && !stats && 'bg-muted')}
                            style={key === 'stats' && stats ? { background: `color-mix(in oklab, ${colorOf(stats)} 18%, transparent)` } : undefined}
                        >
                            {pictures[key]}
                        </span>
                        <span className={cn('min-w-0 px-1 pb-1 text-sm leading-tight font-semibold sm:p-0', on ? 'text-foreground' : 'text-muted-foreground')}>{t(`choice.${key}.title`)}</span>
                    </button>
                )
            })}
        </div>
    )
}

// Left, right, then the one on top.
const TURNS = ['-rotate-12 -translate-x-5 translate-y-2 group-hover:-translate-x-6', 'rotate-12 translate-x-5 translate-y-2 group-hover:translate-x-6', 'translate-y-1 group-hover:translate-y-0.5']

// Three of its cards held like a hand; three blanks until its numbers arrive.
function MiniFan({ stats }: { stats: CoworkerShareStats | null }) {
    const hand = stats ? cardsOf(stats) : []
    return (
        <>
            {TURNS.map((turn, index) => (
                <span key={turn} className={cn('absolute aspect-[9/16] w-8 overflow-hidden rounded bg-background shadow-[0_4px_10px_rgb(0_0_0/0.14)] transition-transform duration-(--motion-base) ease-standard', turn)}>
                    {stats && hand[index] && <CoworkerShareCard card={hand[index]} stats={stats} format="story" />}
                </span>
            ))}
        </>
    )
}

// The coworker, and the same one again arriving on someone else's board.
function MiniDuplicate({ agentId }: { agentId: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <CoworkerFace agentId={agentId} size={30} />
            <PlusIcon className="size-3 text-muted-foreground" />
            <span className="flex size-9 items-center justify-center rounded-lg border border-dashed border-foreground/25 opacity-60 transition-opacity duration-(--motion-base) ease-standard group-hover:opacity-100">
                <CoworkerFace agentId={agentId} size={24} mood="asleep" />
            </span>
        </span>
    )
}
