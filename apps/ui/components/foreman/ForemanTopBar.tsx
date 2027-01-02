'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { type PointerEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'

import { renameSessionAction } from '@/app/api/_actions/session.actions'
import { OpenChatsTabs } from '@/components/agent/sheet/OpenChatsTabs'
import { useSessionRename } from '@/components/agent/sheet/SessionRename'
import { CloseRunningTabDialog } from '@/components/dialogs/CloseRunningTabDialog'
import type { ForemanTabs } from '@/components/foreman/useForemanTabs'
import { useArchiveConversation } from '@/hooks/useArchiveConversation'
import { useDeleteConversation } from '@/hooks/useDeleteConversation'
import { isGeneralTab, type SessionTab } from '@/hooks/useSessionTabs'
import { useCountedUnseenSessionIds } from '@/hooks/useUnseenGroups'
import { isTypingTarget } from '@/lib/typing-target'
import { cn } from '@/lib/utils'
import { useForemanStore } from '@/stores/foreman.store'
import { useForemanThreadsStore } from '@/stores/foreman-threads.store'

type ForemanTopBarProps = {
    conversations: ForemanTabs
    onNewTask: () => void
    /** What opens the bar: the button to the Chief of Staff's card. */
    start?: ReactNode
    /** The button to every conversation and the list it opens, at the end of the bar. */
    history?: ReactNode
    /** After the history: on the board, the position menu and the close button. */
    end?: ReactNode
    /** A tab picked or a new one asked for: on the board, it brings the conversation back over the routines. */
    onConversation?: () => void
    /** On the board, the bar is the column's handle: grabbed outside its buttons and tabs, it docks or floats the column. */
    onDragPointerDown?: (event: PointerEvent<HTMLElement>) => void
    /** On screen and in front: its keyboard shortcuts answer. */
    active?: boolean
    /** General's row, once read: its tab never learns it, and the mark of a result not opened yet needs it. */
    generalId?: string | null
    /** General's right-click menu: start it over. */
    onResetGeneral?: () => void
}

/**
 * The Chief of Staff's bar, the one a coworker's chat has, in the Simple view's middle and on the board:
 * its tabs on the shell's frame, General pinned first, then the threads opened here, between its card
 * button and its history.
 */
export function ForemanTopBar({ conversations, onNewTask, start, history, end, onConversation, onDragPointerDown, active = true, generalId = null, onResetGeneral }: ForemanTopBarProps) {
    const t = useTranslations('foreman.threads')
    const generalTitle = t('general')
    const { tabs, activeIndex, rowById, waitsIn, show, close, closeOthers, move, updateTabTitle, titlesRead } = conversations
    const [pendingCloseIndex, setPendingCloseIndex] = useState<number | null>(null)
    const unseenIds = useCountedUnseenSessionIds(FOREMAN_AGENT_ID)

    const shownTabs = useMemo(() => tabs.map(tab => (isGeneralTab(tab) ? { ...tab, id: tab.id ?? generalId, title: generalTitle } : { ...tab, title: (tab.id && rowById.get(tab.id)?.title) || tab.title })), [tabs, rowById, generalTitle, generalId])

    // A thread still working asks first, as a coworker's does: closing its tab is not stopping it.
    const requestClose = useCallback(
        (index: number) => {
            if (isGeneralTab(tabs[index])) return
            const id = tabs[index]?.id
            if (id && rowById.get(id)?.status === 'working') setPendingCloseIndex(index)
            else close(index)
        },
        [tabs, rowById, close]
    )

    const draftId = useForemanStore(state => state.draftId)
    // Null on a "New conversation" the hub has not written down yet: there is nothing to archive nor to delete.
    const writtenIdOf = (tab: SessionTab | undefined): string | null => (!tab?.id || (tab.id === draftId && !rowById.has(tab.id)) || waitsIn(tab.id) ? null : tab.id)
    const archiveConversation = useArchiveConversation()
    const archive = (index: number) => {
        const id = writtenIdOf(tabs[index])
        if (id) void archiveConversation(id)
        else close(index)
    }
    const deletion = useDeleteConversation()
    const deleteOf = (tab: SessionTab) => {
        const id = writtenIdOf(tab)
        return id ? () => deletion.ask(id) : undefined
    }

    // Cmd/Ctrl+Backspace closes the thread on screen, outside a field where it deletes the last word.
    useEffect(() => {
        if (!active) return
        const handleKeyDown = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key !== 'Backspace') return
            if (isTypingTarget(event.target)) return
            event.preventDefault()
            requestClose(activeIndex)
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    }, [active, requestClose, activeIndex])

    // The tab takes the new title at once, from the list it reads it in: the sessions channel is slower.
    const rename = useSessionRename(
        useCallback(
            async (id: string, title: string) => {
                const renamed = await renameSessionAction(id, title)
                if (!renamed) return false
                updateTabTitle(id, title)
                useForemanThreadsStore.getState().rename(id, title)
                return true
            },
            [updateTabTitle]
        )
    )

    return (
        <>
            <div onPointerDown={onDragPointerDown} className={cn('relative z-10 flex min-h-12 shrink-0 items-end gap-1 px-2 [--accent:var(--shell-hover)] *:not-data-[slot=tabs]:mb-1.5', onDragPointerDown && 'md:cursor-grab')}>
                {start}
                <div data-slot="tabs" className="min-w-0 flex-1">
                    <OpenChatsTabs look="browser" tabs={shownTabs} activeIndex={activeIndex} onSelect={index => { show(index); onConversation?.() }} onClose={requestClose} onCloseOthers={index => closeOthers(index, tab => !!tab.id && rowById.get(tab.id)?.status === 'working')} onArchive={archive} deleteOf={deleteOf} deleteLockedReason={deletion.lockedReason} onCreate={() => { onNewTask(); onConversation?.() }} onMove={move} rename={rename} titlesRead={titlesRead} statusOf={tab => (tab.id ? rowById.get(tab.id)?.status : undefined)} unseenIds={unseenIds} onResetGeneral={onResetGeneral} />
                </div>
                {history}
                {end}
            </div>
            {deletion.dialog}
            <CloseRunningTabDialog
                open={pendingCloseIndex !== null}
                onOpenChange={open => !open && setPendingCloseIndex(null)}
                onConfirm={() => {
                    if (pendingCloseIndex !== null) close(pendingCloseIndex)
                    setPendingCloseIndex(null)
                }}
            />
        </>
    )
}
