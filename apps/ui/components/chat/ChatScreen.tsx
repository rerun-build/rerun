'use client'

import { AnimatePresence } from 'motion/react'
import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { FOREMAN_AGENT_ID, runUsesScreen } from '@rerun/contracts'

import type { TakeoverRequestState } from '@/components/chat/TakeoverAsk'
import { DesktopScreenLoader } from '@/components/desktop/DesktopScreenLoader'
import { DesktopViewer } from '@/components/desktop/DesktopViewer'
import { FloatingScreen } from '@/components/desktop/FloatingScreen'
import { ScreenCard } from '@/components/desktop/ScreenCard'
import { ScreenFace } from '@/components/desktop/ScreenFace'
import { ScreenMirror } from '@/components/desktop/ScreenMirror'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useAgentScreen } from '@/hooks/useAgentScreen'
import { useSeenInThread } from '@/hooks/useSeenInThread'
import { type TakeoverAskInput, useTakeoverRequest } from '@/hooks/useTakeoverRequest'
import { useBoardStore } from '@/stores/board.store'
import { useDesktopStore } from '@/stores/desktop.store'

// Whether a coworker's thread asks for its screen (its run works on it, or it asks to hand over), and
// whether the screen itself is drawn there rather than its fallback: it then stands in for the line under
// the thread, and the coworker stays by its steps.
export function useChatScreenSlot(messages: Parameters<typeof runUsesScreen>[0], running: boolean, takeoverAsked: boolean) {
    const runOnScreen = useMemo(() => runUsesScreen(messages), [messages])
    const [onThread, setOnThread] = useState(false)
    const shown = (running && runOnScreen) || takeoverAsked
    return { shown, onThread: shown && onThread, setOnThread }
}

type ChatScreenProps = {
    agentId: string
    // Whether this conversation is the one on screen: a hidden one keeps its takeover but no connection.
    active: boolean
    site: string | null
    takeoverAsk: TakeoverAskInput | null
    onTakeoverDone: (summary: string) => void
    onTakeoverSkip: () => void
    scroller: HTMLElement | null
    // The chat's own box, where the thumbnail floats when the thread scrolls away from the screen.
    floatingHost: HTMLElement | null
    arriveRef?: RefObject<HTMLDivElement | null>
    // What the thread shows instead when there is no screen to show: the run's activity loader.
    fallback: ReactNode
    // Told whether the screen itself is in the thread, rather than its fallback.
    onScreenOnThread?: (shown: boolean) => void
}

// The coworker's screen as the last block of the run that uses it, with the takeover it asks for.
export function ChatScreen({ agentId, active, takeoverAsk, onTakeoverDone, onTakeoverSkip, ...block }: ChatScreenProps) {
    const takeover = useTakeoverRequest(agentId, takeoverAsk, onTakeoverDone, onTakeoverSkip)
    // The Chief of Staff's thread is in its column, never in a coworker's sheet of the board.
    const selected = useBoardStore(s => s.selectedAgentId === agentId) || agentId === FOREMAN_AGENT_ID
    const computer = useWorkspaceFeature('computer')
    if (!active || !selected || !computer) return block.fallback
    return <ScreenBlock agentId={agentId} takeover={takeover} {...block} />
}

type ScreenBlockProps = Pick<ChatScreenProps, 'agentId' | 'site' | 'scroller' | 'floatingHost' | 'arriveRef' | 'fallback' | 'onScreenOnThread'> & { takeover: TakeoverRequestState | undefined }

function ScreenBlock({ agentId, site, takeover, scroller, floatingHost, arriveRef, fallback, onScreenOnThread }: ScreenBlockProps) {
    const t = useTranslations('chat.screen')
    const { screen, onDisconnect } = useAgentScreen(agentId)
    const openDesktop = useDesktopStore(s => s.openDesktop)
    const driving = useDesktopStore(s => s.agentId === agentId)
    const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
    const [card, setCard] = useState<HTMLDivElement | null>(null)
    const cardSeen = useSeenInThread(card, scroller)

    const cardRef = useCallback(
        (node: HTMLDivElement | null) => {
            setCard(node)
            if (arriveRef) arriveRef.current = node
        },
        [arriveRef]
    )

    const takeControl = () => (takeover ? takeover.onOpen() : openDesktop(agentId))
    const live = screen.status === 'live'
    const unavailable = screen.status === 'error' || screen.status === 'disconnected'
    const shown = !unavailable || !!takeover
    useLayoutEffect(() => {
        if (!shown) return
        onScreenOnThread?.(true)
        return () => onScreenOnThread?.(false)
    }, [shown, onScreenOnThread])
    if (!shown) return fallback

    return (
        <>
            <ScreenCard
                ref={cardRef}
                live={live}
                site={takeover?.site ?? site}
                screen={<ScreenFace status={screen.status}>{screen.status === 'live' && <DesktopViewer viewOnly socketUrl={screen.socketUrl} onDisconnect={onDisconnect} onCanvas={setCanvas} />}</ScreenFace>}
                takeover={takeover}
                onTakeControl={takeControl}
            />
            {floatingHost &&
                createPortal(
                    <AnimatePresence>
                        {!cardSeen && !driving && (
                            <FloatingScreen key="mini" className="top-1" takeControlLabel={takeover ? t('openBrowser') : t('takeControl')} onTakeControl={takeControl}>
                                <ScreenFace status={screen.status}>{canvas ? <ScreenMirror source={canvas} /> : <DesktopScreenLoader compact className="bg-muted/40" />}</ScreenFace>
                            </FloatingScreen>
                        )}
                    </AnimatePresence>,
                    floatingHost
                )}
        </>
    )
}
