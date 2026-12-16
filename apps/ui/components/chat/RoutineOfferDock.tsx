'use client'

import { bestEffort, FOREMAN_AGENT_ID, ROUTINE_OFFER_SETTLE_MS } from '@rerun/contracts'
import { RoutineOfferBlock, type RoutineOfferState } from '@rerun/ui/chat'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { decideRoutineOfferAction, readRoutineOfferAction } from '@/app/api/_actions/routine-offer.actions'
import { useBoxManageReason } from '@/hooks/useBoxManageReason'
import { useCanDecideForCoworker } from '@/hooks/useCanDecideForCoworker'
import { useErrorText } from '@/hooks/useErrorText'
import { useBoardStore } from '@/stores/board.store'

const SLIDE = { initial: { height: 0, opacity: 0 }, animate: { height: 'auto', opacity: 1 }, exit: { height: 0, opacity: 0 }, transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] as const } }
// How long "Routine created" stays before the card leaves.
const CREATED_SHOWN_MS = 6000

type Shown = { sessionId: string; state: RoutineOfferState; slug: string | null; coworkerName: string }

/**
 * The offer to turn a coworker's first real mission of a trial into a routine, above the composer of
 * the conversation it ran in. The hub writes it a moment after the run ends: it is read again shortly
 * after each turn, and on opening the conversation.
 */
// `nameShown` replaces the coworker's name the offer carries: the Chief of Staff's column knows the name it was given.
export function RoutineOfferDock({ agentId, nameShown, sessionId, runStatus }: { agentId: string; nameShown?: string; sessionId: string | null; runStatus: string }) {
    const [shown, setShown] = useState<Shown | null>(null)
    const errorText = useErrorText()
    const canDecide = useCanDecideForCoworker(agentId)
    const manageReason = useBoxManageReason(agentId)
    const openAgentSchedule = useBoardStore(state => state.openAgentSchedule)
    const current = shown && shown.sessionId === sessionId ? shown : null

    const show = useCallback(
        (offer: { coworkerName: string } | null) => {
            if (!sessionId) return
            setShown(previous => (offer ? { sessionId, state: 'offered', slug: null, coworkerName: offer.coworkerName } : previous?.sessionId === sessionId && previous.state !== 'offered' ? previous : null))
        },
        [sessionId]
    )

    const refresh = useCallback(async () => {
        if (sessionId) show(await readRoutineOfferAction(sessionId))
    }, [sessionId, show])

    useEffect(() => {
        if (!sessionId) return
        let cancelled = false
        bestEffort(
            readRoutineOfferAction(sessionId).then(offer => !cancelled && show(offer)),
            'routine offer: read'
        )
        return () => {
            cancelled = true
        }
    }, [sessionId, show])

    const previousStatus = useRef(runStatus)
    useEffect(() => {
        const previous = previousStatus.current
        previousStatus.current = runStatus
        if (runStatus === 'streaming' || runStatus === 'submitted') return
        if (previous !== 'streaming' && previous !== 'submitted') return
        const timer = setTimeout(() => bestEffort(refresh(), 'routine offer: read after a turn'), ROUTINE_OFFER_SETTLE_MS)
        return () => clearTimeout(timer)
    }, [runStatus, refresh])

    useEffect(() => {
        if (current?.state !== 'created') return
        const timer = setTimeout(() => setShown(null), CREATED_SHOWN_MS)
        return () => clearTimeout(timer)
    }, [current?.state])

    const decide = async (decision: 'create' | 'dismiss') => {
        if (!sessionId) return
        const coworkerName = current?.coworkerName ?? ''
        if (decision === 'dismiss') setShown(null)
        else setShown({ sessionId, state: 'creating', slug: null, coworkerName })
        const result = await decideRoutineOfferAction(sessionId, decision, Intl.DateTimeFormat().resolvedOptions().timeZone)
        if (!result.success) {
            toast.error(errorText(result))
            await refresh()
            return
        }
        if (decision === 'create') setShown({ sessionId, state: 'created', slug: result.slug, coworkerName })
    }

    // The Chief of Staff's routines live in its own column, not in a coworker's panel of the board.
    const slug = current?.slug
    const openRoutine = slug && agentId !== FOREMAN_AGENT_ID ? () => openAgentSchedule(agentId, slug) : undefined

    return (
        <AnimatePresence initial={false}>
            {current && (
                <motion.div key="routine-offer" {...SLIDE} className="overflow-hidden">
                    <div className="pb-2">
                        <RoutineOfferBlock
                            agentName={nameShown ?? current.coworkerName}
                            state={current.state}
                            onAccept={() => void decide('create')}
                            onDismiss={() => void decide('dismiss')}
                            decisionDisabledReason={canDecide ? undefined : manageReason}
                            onOpenRoutine={openRoutine}
                        />
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
