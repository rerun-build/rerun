'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Input } from '@/components/ui/input'

import { ShareAgentSend } from '../ShareAgentSend'
import { LeftBehindNotice } from './LeftBehindNotice'
import { ShareTeamList } from './ShareTeamList'
import { matching, startingWith } from './team-boxes'
import type { ShareTeamFlow, TeamBox } from './useShareTeamFlow'

const SHOWN_FACES = 7

// Two columns: every coworker of the workspace on one side, the group that leaves and what it takes on
// the other.
export function ShareTeamColumns({ boxes, fromBoxId, flow }: { boxes: TeamBox[]; fromBoxId: string; flow: ShareTeamFlow }) {
    const t = useTranslations('agent.shareTeam')
    const [query, setQuery] = useState('')
    return (
        <div className="grid sm:h-[34rem] sm:max-h-[calc(92dvh-9rem)] sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto border-b p-4 sm:border-e sm:border-b-0">
                <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('search')} aria-label={t('search')} />
                <ShareTeamList boxes={matching(startingWith(boxes, fromBoxId), query)} flow={flow} />
            </div>
            <div className="min-h-0 overflow-y-auto">
                <div className="flex flex-col gap-3 px-4 pt-4">
                    <Group flow={flow} />
                    <LeftBehindNotice flow={flow} />
                </div>
                <ShareAgentSend flow={flow.share} count={flow.picked.length} />
            </div>
        </div>
    )
}

function Group({ flow }: { flow: ShareTeamFlow }) {
    const t = useTranslations('agent.shareTeam')
    const hidden = flow.picked.length - SHOWN_FACES
    return (
        <div className="flex h-28 items-center justify-center rounded-xl bg-muted/50 px-4">
            {flow.picked.length === 0 && <p className="text-xs text-muted-foreground">{t('nobody')}</p>}
            <AnimatePresence mode="popLayout" initial={false}>
                {flow.picked.slice(0, SHOWN_FACES).map(member => (
                    <motion.span key={member.id} layout="position" {...MOTION.pop} className="-mx-1">
                        <CoworkerFace agentId={member.id} size={52} alive />
                    </motion.span>
                ))}
            </AnimatePresence>
            {hidden > 0 && <span className="ps-3 text-sm font-medium text-muted-foreground tabular-nums">+{hidden}</span>}
        </div>
    )
}
