import { agentKindOfEngineId, agentKindPolicy, isScheduledSource, type ThreadActivity, type ThreadRow } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { BorderBeam } from '@rerun/ui'
import { FOREMAN_MOTION } from '@rerun/ui/foreman'
import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { LiveActivityLabel, onPageClock, useLivePhase } from '@/components/agent/LiveActivityLabel'
import { Orb } from '@/components/foreman/Orb'
import { ShaderBand, useDeepBandColors } from '@/components/ui/shader-band'
import { CalendarClock, ChevronRightIcon, WebhookIcon } from '@/lib/icons'
import { shortRelativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'

export const LIVE_CARD = { height: 56, maxWidth: 400 }

const BEAM_SECONDS = 6
// The grain drifts for minutes before it comes back: two cards start far apart in it.
const GRAIN_SPREAD_MS = 60_000

/** What says a thread was started by a routine or a webhook. */
export function ThreadSourceIcon({ thread }: { thread: ThreadRow }) {
    if (!isScheduledSource(thread.source)) return null
    const Icon = thread.source === 'trigger' ? WebhookIcon : CalendarClock
    return <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
}

// The beam has two opposite arcs: it looks the same after half a turn, so its places share one half.
function LiveBeam({ phase }: { phase: number }) {
    const [start] = useState(() => onPageClock(phase / 2, BEAM_SECONDS))
    return <BorderBeam tone="brand" animated duration={BEAM_SECONDS} phase={start} />
}

function LiveOrb({ phase }: { phase: number }) {
    const [start] = useState(() => onPageClock(phase, FOREMAN_MOTION.thinking.period))
    return <Orb size={24} state="thinking" facing="right" phase={start} />
}

/** A running thread as a card laid over its row: the coworker at work, and what it does right now. */
export function LiveThread({ thread, agentId, activity }: { thread: ThreadRow; agentId: string; activity?: ThreadActivity }) {
    const t = useTranslations('agent.threadBranch')
    const locale = useLocale()
    const grain = useDeepBandColors()
    const phase = useLivePhase(thread.id)
    const isOrb = agentKindPolicy(agentKindOfEngineId(agentId)).look !== 'buddy'
    const { act, label } = activity ?? { act: 'working' as const, label: t('working') }
    return (
        <motion.span {...MOTION.fade} className="pointer-events-none absolute inset-0 flex items-center gap-2.5 rounded-[inherit] bg-card ps-2 pe-2.5 text-start text-sm">
            {phase !== null && <LiveBeam phase={phase} />}
            <span className={cn('relative flex size-10 shrink-0 items-center justify-center rounded-md', isOrb && 'bg-muted')}>
                {phase !== null && !isOrb && <ShaderBand colors={grain} fade={false} phase={phase * GRAIN_SPREAD_MS} className="rounded-md" />}
                {phase !== null && isOrb && <LiveOrb phase={phase} />}
                {!isOrb && <CoworkerFace agentId={agentId} size={26} alive act={act} beat={thread.id} />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    <ThreadSourceIcon thread={thread} />
                    <span className="truncate font-medium">{formatContact(thread.title, locale)}</span>
                </span>
                <span className="relative flex h-4 min-w-0 text-xs">
                    <LiveActivityLabel phase={phase} label={label} />
                </span>
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shortRelativeTime(thread.createdAt, locale)}</span>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-300 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
        </motion.span>
    )
}
