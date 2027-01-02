'use client'

import { AgentLockedOverlay } from '@/components/agent/AgentLockedOverlay'
import { AgentPanelChat } from '@/components/agent/AgentPanelChat'
import { AgentCard, CardDestinationGhost, type CardOpenHandler } from '@/components/agent/sheet/AgentCard'
import type { ChatsFilter } from '@/components/agent/sheet/AgentChatsList'
import { AgentView } from '@/components/agent/sheet/AgentView'
import { AgentViewExpander, type CardOrigin, measureCardOrigin } from '@/components/agent/sheet/AgentViewExpander'
import { FloatingSurface, Scrim } from '@/components/agent/sheet/floating'
import { ShareAgentDialog } from '@/components/agent/share/ShareAgentDialog'
import { AgentDesktopView } from '@/components/desktop/AgentDesktopView'
import { DeleteAgentDialog } from '@/components/dialogs/DeleteAgentDialog'
import { SidePanel } from '@/components/layout/SidePanel'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { CardToggle } from '@/components/workspace-view/DetailsToggle'
import { SHELL_SURFACE } from '@/components/workspace-view/shell-surface'
import { useDetailsBesideChat } from '@/components/workspace-view/useDetailsOpen'
import { useConnectorServices } from '@/hooks/useConnectorServices'
import { useOpenedAgents } from '@/hooks/useOpenedAgents'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { useAgentSheetView } from '@/hooks/useAgentSheetView'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import { FOREMAN_COLUMN_QUERY } from '@/lib/foreman-open'
import { XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'
import { useDesktopStore } from '@/stores/desktop.store'
import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useState } from 'react'

// What opens on the chat, one at a time: the coworker's card, or its list of threads.
// `entered` is the card's button a screen grew out of, while that screen is open over the card.
type Surface = { kind: 'card'; entered?: CardOrigin } | { kind: 'chats'; filter: ChatsFilter }

// Where the card opens: a column the panel grows by on a wide screen, a sheet from the right below,
// and over the chat on a phone, where the panel is itself a sheet from the bottom.
type CardPlace = 'column' | 'sheet' | 'floating'

/**
 * At rest the panel is the chat, drawn as the Classic view draws it: the coworker's face, its
 * conversations as tabs and the button listing them on the frame, the conversation in a surface raised
 * under the active tab. The face opens the card beside the chat, and a destination picked on the card
 * grows out of its button to fill the chat; the way back folds the screen into that button.
 * A screen opened by a link has no button to grow from: it takes the thread's place at once.
 */
export function AgentPanel() {
    const t = useTranslations('agent')
    const agents = useBoardStore(s => s.agents)
    const selectedAgentId = useBoardStore(s => s.selectedAgentId)
    const selectAgent = useBoardStore(s => s.selectAgent)
    const sessions = useBoardStore(s => s.sessions)
    const openDesktop = useDesktopStore(s => s.openDesktop)
    const { access, needsMachineReason } = useWorkspaceAccess()
    const workspacePaused = access !== 'live'
    const agent = agents.find(a => a.id === selectedAgentId)
    const servicesNeedConfig = useConnectorServices(selectedAgentId ?? undefined).needsConfig
    const [surface, setSurface] = useState<Surface | null>(null)
    // Declared before the screen's own effects: a link landing with a new coworker opens its list on
    // top of this reset, not under it.
    useEffect(() => {
        setSurface(null)
    }, [selectedAgentId])
    const [newThreadFor, setNewThreadFor] = useState<string | null>(null)
    const { setViewTab, displayedTab } = useAgentSheetView(request => {
        setSurface(request.kind === 'chats' ? { kind: 'chats', filter: request.filter } : request.kind === 'card' ? { kind: 'card' } : null)
        if (request.kind === 'newThread') {
            setViewTab(null)
            setNewThreadFor(useBoardStore.getState().selectedAgentId)
        }
    })
    const [grownFrom, setGrownFrom] = useState<CardOrigin | null>(null)
    const openedAgentIds = useOpenedAgents()
    const [pendingOpenSession, setPendingOpenSession] = useState<{ sessionId: string; title: string; runId: string | null } | null>(null)
    const [deleteOpen, setDeleteOpen] = useState(false)
    const [shareOpen, setShareOpen] = useState(false)
    const besideChat = useDetailsBesideChat()
    const onPhone = useIsMobile(FOREMAN_COLUMN_QUERY)
    const cardPlace: CardPlace = besideChat ? 'column' : onPhone ? 'floating' : 'sheet'

    const attentionCount = useMemo(() => sessions.filter(s => s.agentId === selectedAgentId && ATTENTION_STATUSES.has(s.status)).length, [sessions, selectedAgentId])
    const working = useMemo(() => sessions.some(s => s.agentId === selectedAgentId && s.status === 'working'), [sessions, selectedAgentId])

    const isOpen = !!selectedAgentId
    const closePanel = useCallback(() => selectAgent(null), [selectAgent])

    const openView: CardOpenHandler = (tab, from, shape) => {
        setSurface({ kind: 'card', entered: measureCardOrigin(tab, shape, from) ?? undefined })
        setViewTab(tab)
    }

    const backToCard = () => {
        setViewTab(null)
        setSurface({ kind: 'card' })
    }

    const openSession = (sessionId: string, title: string, runId: string | null) => {
        setPendingOpenSession({ sessionId, title, runId })
        setViewTab(null)
    }

    const openComputer = (agentId: string) => {
        setSurface(null)
        openDesktop(agentId)
    }

    const toggleSurface = (next: Surface) => setSurface(current => (current?.kind === next.kind ? null : next))

    // A switched-off agent has nothing to show: its thread and screens would describe a running agent.
    // The name pill goes above the veil, so Settings and deletion stay reachable to free a slot. Except
    // for a paused workspace: its machine is archived, Settings has nothing to read either.
    const locked = !!agent && (workspacePaused || (!!agent.disabledAt && displayedTab !== 'settings'))
    // A locked coworker has no conversations to list: the surface and its scrim stay down together.
    const shownSurface = surface?.kind === 'chats' && locked ? null : surface
    const enteredFrom = displayedTab && shownSurface?.kind === 'card' ? shownSurface.entered : undefined
    // A screen grown out of the card covers the thread, its pills and the card, all kept underneath
    // so they are already in place when it folds back.
    const threadShown = !displayedTab || !!enteredFrom
    // Once grown, nothing it covers is painted any more: blurred and faded layers under an opaque
    // screen ran a phone's GPU out of tiles, and Android Chrome left holes in the screen (RER-93).
    // The blurred ones (veil, pills, scrim) go, since a hidden backdrop-filter still paints in
    // Chromium; the thread and the card stay mounted, only hidden. The way back clears
    // `enteredFrom`, so they are all there again before the screen folds.
    const covered = !!enteredFrom && grownFrom === enteredFrom
    const cardShown = !!agent && threadShown && shownSurface?.kind === 'card'
    // The list of conversations is a popover of the header, which closes on its own: only the card is
    // dismissed here, and only the card over the chat dims it; beside it or in its sheet the chat stays readable.
    const surfaceDismissible = cardShown && !covered
    const scrimmed = surfaceDismissible && cardPlace === 'floating'

    // Escape does what the scrim does. A key typed in a field (a rename), in a dialog or a menu opened over the surface, or in a floating window is theirs.
    useEffect(() => {
        if (!surfaceDismissible) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [data-floating-window]')) return
            // Taken first and spent: the Chief of Staff's column, which also closes on Escape, stays open.
            event.preventDefault()
            setSurface(null)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [surfaceDismissible])

    const card = (presentation: 'floating' | 'docked') =>
        agent && (
            <AgentCard
                agent={agent}
                onOpen={openView}
                onClose={() => setSurface(null)}
                onShare={() => setShareOpen(true)}
                onDelete={() => setDeleteOpen(true)}
                onOpenComputer={() => openComputer(agent.id)}
                working={working}
                servicesNeedConfig={servicesNeedConfig}
                needsMachineReason={needsMachineReason}
                presentation={presentation}
            />
        )

    const column =
        cardPlace === 'column' ? (
            <AnimatePresence initial={false}>
                {cardShown && (
                    <motion.div key="card" {...MOTION.widen} className="flex h-full shrink-0 overflow-hidden">
                        <aside aria-label={t('agentPanel.coworkerCard')} className="flex h-full w-[22rem] flex-col border-s border-border/60 bg-background">
                            {card('docked')}
                        </aside>
                    </motion.div>
                )}
            </AnimatePresence>
        ) : undefined

    const screen = agent && displayedTab && (
        <AgentView
            agent={agent}
            tab={displayedTab}
            onTabChange={setViewTab}
            onBack={backToCard}
            onClose={closePanel}
            onOpenSession={openSession}
            overlay={locked && <AgentLockedOverlay agent={agent} />}
        />
    )

    return (
        <SidePanel isOpen={isOpen} onDismiss={closePanel} aside={column} asideOpen={cardPlace === 'column' && cardShown}>
            {agent && (
                <>
                    <DeleteAgentDialog agentId={agent.id} agentName={agent.name} open={deleteOpen} onOpenChange={setDeleteOpen} />
                    <ShareAgentDialog agentId={agent.id} agentName={agent.name} open={shareOpen} onOpenChange={setShareOpen} />
                </>
            )}
            <AgentDesktopView />
            {/* Chats stay mounted even when the sheet is closed (selectedAgentId null) or a screen is
                shown: do not unmount, to preserve the stream. */}
            {openedAgentIds.map(id => (
                <div key={id} className={threadShown && selectedAgentId === id ? cn('absolute inset-0 flex flex-col bg-shell-frame px-1.5 pb-1.5 [--background:var(--shell-frame)] md:px-2 md:pb-2', covered && 'invisible') : 'hidden'}>
                    <AgentPanelChat
                        surfaceClassName={SHELL_SURFACE}
                        agentId={id}
                        agentName={agents.find(a => a.id === id)?.name ?? t('panelsShared.yourCoworker')}
                        selected={selectedAgentId === id && !displayedTab && !locked}
                        openSessionRequest={selectedAgentId === id ? pendingOpenSession : null}
                        onOpenSessionConsumed={() => setPendingOpenSession(null)}
                        chats={selectedAgentId === id && shownSurface?.kind === 'chats' ? shownSurface.filter : null}
                        onCloseChats={() => setSurface(null)}
                        onOpenChats={() => setSurface({ kind: 'chats', filter: 'all' })}
                        chatsAttention={selectedAgentId === id ? attentionCount : 0}
                        headerStart={<CardToggle label={t('agentPanel.coworkerCard')} avatar={<CoworkerFace agentId={id} size={28} alive />} open={selectedAgentId === id && shownSurface?.kind === 'card'} onToggle={() => toggleSurface({ kind: 'card' })} />}
                        headerEnd={
                            <Button aria-label={t('panelsShared.closePanel')} variant="ghost" size="icon-sm" onClick={closePanel}>
                                <XIcon className="size-4" />
                            </Button>
                        }
                        newThreadRequest={selectedAgentId === id && newThreadFor === id}
                        onNewThreadConsumed={() => setNewThreadFor(null)}
                    />
                </div>
            ))}
            {screen && !enteredFrom && <div className="absolute inset-0 flex flex-col">{screen}</div>}

            {/* Under the header, which stays: the card holds the settings that free a slot or switch it back on. */}
            {agent && locked && !displayedTab && (
                <div className={cn('absolute inset-x-1.5 top-12 bottom-1.5 z-10 flex flex-col md:inset-x-2 md:bottom-2', SHELL_SURFACE)}>
                    <AgentLockedOverlay agent={agent} />
                </div>
            )}

            <AnimatePresence>
                {scrimmed && <Scrim key="scrim" onClose={() => setSurface(null)} />}
                {cardShown && cardPlace === 'floating' && (
                    <FloatingSurface key="card" receded={!!enteredFrom} className={cn('inset-x-3 top-14 max-h-[calc(100%-4.5rem)] md:inset-x-5', covered && 'invisible')}>
                        {card('floating')}
                    </FloatingSurface>
                )}
                {screen && enteredFrom && (
                    <AgentViewExpander key="screen" origin={enteredFrom} onGrown={() => setGrownFrom(enteredFrom)} ghost={<CardDestinationGhost tab={enteredFrom.tab} shape={enteredFrom.shape} />}>
                        {screen}
                    </AgentViewExpander>
                )}
            </AnimatePresence>
            {cardPlace === 'sheet' && (
                // Away while a screen it opened fills the chat, back with the way back.
                <Sheet open={cardShown && !displayedTab} onOpenChange={open => !open && setSurface(null)}>
                    <SheetContent side="right" showCloseButton={false} aria-describedby={undefined} className="gap-0 bg-background p-0 data-[side=right]:w-[calc(100%-3rem)] data-[side=right]:sm:max-w-[400px]">
                        <SheetTitle className="sr-only">{t('agentPanel.coworkerCard')}</SheetTitle>
                        {card('docked')}
                    </SheetContent>
                </Sheet>
            )}
        </SidePanel>
    )
}
