'use client'

import { ForemanCard } from '@/components/foreman/ForemanCard'
import { ForemanRoutines } from '@/components/foreman/ForemanRoutines'
import { SHELL_SURFACE } from '@/components/workspace-view/shell-surface'
import { cn } from '@/lib/utils'
import { useForemanStore } from '@/stores/foreman.store'

/**
 * On the board, what the orb opens in place of the conversation: the Chief of Staff's card with the
 * routines at its foot, or the routines alone on a machine that keeps no card yet. `framed`, on the
 * surface raised under its tabs; otherwise under the header laid over the column.
 */
export function ForemanBoardRoutines({ framed, docked, hasCard }: { framed: boolean; docked: boolean; hasCard: boolean }) {
    if (!hasCard) return <ForemanRoutines docked={docked} className={cn('min-h-0 flex-1', framed ? SHELL_SURFACE : 'pt-24')} />
    return (
        <div className={cn('flex min-h-0 flex-1 flex-col', framed ? cn('pt-4', SHELL_SURFACE) : 'pt-28 md:pt-24')}>
            <ForemanCard onClose={() => useForemanStore.getState().setTab('assistant')}>
                <ForemanRoutines docked={docked} className="min-h-0 flex-1" />
            </ForemanCard>
        </div>
    )
}
