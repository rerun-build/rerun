'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { PlusIcon } from '@/lib/icons'

import type { ShareTeamFlow } from './useShareTeamFlow'

// A coworker sent without the one it hands work to arrives with a call nobody answers.
export function LeftBehindNotice({ flow }: { flow: ShareTeamFlow }) {
    const t = useTranslations('agent.shareTeam')
    return (
        <AnimatedList className="flex flex-col gap-2 empty:hidden">
            {flow.leftBehind.map(({ from, to }) => (
                <AnimatedListItem key={`${from.id}:${to.id}`} className="flex items-center gap-2.5 rounded-xl border border-dashed border-border py-2 ps-3 pe-2">
                    <CoworkerFace agentId={to.id} size={24} mood="asleep" />
                    <span className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">{t('leftBehind', { from: from.name, to: to.name })}</span>
                    <Button type="button" size="sm" variant="outline" disabled={flow.full} onClick={() => flow.pickAll([to.id], true)}>
                        <PlusIcon className="size-3.5" />
                        {t('add')}
                    </Button>
                </AnimatedListItem>
            ))}
        </AnimatedList>
    )
}
