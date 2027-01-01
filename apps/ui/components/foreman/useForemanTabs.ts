'use client'

import { FOREMAN_AGENT_ID, type ThreadRow } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useOpenChatsSync } from '@/hooks/useOpenChatsSync'
import { isGeneralTab, loadFromStorage, useSessionTabs, type SessionTab } from '@/hooks/useSessionTabs'
import { useKeptRecordings } from '@/hooks/useKeptRecordings'
import { foremanThreadUid } from '@/lib/foreman/general'
import { dropKeptRecordings, updateKeptRecording } from '@/lib/voice/kept-recordings'
import { useSession } from '@/supabase/session/SessionProvider'

type ForemanTabsOptions = {
    /** The conversation on screen: General's id, or one of its threads. */
    sessionId: string
    inThread: boolean
    /** The "New conversation" last opened, until it is left: it has an id before the hub writes it down. */
    draftId: string | null
    /** The thread on screen is a "New conversation" nobody has written in yet. */
    blankDraft: boolean
    /** The conversation on screen was read, and holds nothing. */
    empty: boolean
    /** Moves on each time a thread is asked for, the one on screen included. */
    threadOpenRequest: number
    threads: ThreadRow[]
    /** Whether `threads` holds the list as read: a tab's title comes from there, or from this device before. */
    threadListRead: boolean
    untitled: string
    /** The Chief of Staff of the engine is known: only it has threads, and until then the tabs decide nothing. */
    hasThreads: boolean
    /** The engine's Chief of Staff, its chat in front of the person. */
    onScreen: boolean
    onShowGeneral: () => void
    onOpenThread: (id: string) => void
    onDraftAgain: () => void
}

/**
 * The Chief of Staff's open conversations, wherever its column is: General, then the threads opened
 * here, kept across reloads and devices. The store says which conversation is on screen; the tabs
 * follow it, whoever opened it (+, the history, a notification).
 */
export function useForemanTabs({ sessionId, inThread, draftId, blankDraft, empty, threadOpenRequest, threads, threadListRead, untitled, hasThreads, onScreen, onShowGeneral, onOpenThread, onDraftAgain }: ForemanTabsOptions) {
    // The foreman's id is the same in every workspace: its tabs are kept per workspace, once it is known.
    const workspaceId = useSession().workspace?.id
    const storageKey = `${FOREMAN_AGENT_ID}:${workspaceId ?? 'none'}`
    const sessionTabs = useSessionTabs(storageKey, { stored: workspaceId !== undefined })
    const { tabs, activeIndex, selectTab, closeTab, closeOtherTabs, moveTab, openTab, updateTabTitle, hubRevision } = sessionTabs

    // The store opens on General after a reload, the tabs on the conversation left on this device (RER-679):
    // it comes back once, and the hub's arrival then moves it to General if another device was picked since,
    // which it would not if the return counted as a thread asked for. Read while rendering: the workspace is
    // known after the first render, and an effect of that commit already writes the tabs of its key again.
    const leftOnLoad = useMemo(() => {
        if (workspaceId === undefined) return null
        const kept = loadFromStorage(storageKey)
        const tab = kept?.tabs[kept.activeIndex]
        return tab?.id && !isGeneralTab(tab) ? tab.id : null
    }, [workspaceId, storageKey])
    const restoredFor = useRef<string | null>(null)
    const restoreRequest = useRef<number | null>(null)

    const rowById = useMemo(() => new Map(threads.map(row => [row.id, row])), [threads])
    // The "New conversation"s where a voice message waits to leave: nothing but their tab leads back to it.
    const { mine: recordings, read: recordingsRead } = useKeptRecordings()
    const unwritten = useMemo(() => recordings.filter(recording => recording.unwritten), [recordings])
    const writtenUids = new Set(threads.map(row => foremanThreadUid(row.id)))
    // A string, so a list of threads read again changes nothing below while the same ones wait.
    const waitingUids = unwritten.flatMap(({ conversation }) => (writtenUids.has(conversation) ? [] : conversation)).join()
    const waitsIn = useCallback((id: string) => waitingUids.split(',').includes(foremanThreadUid(id)), [waitingUids])
    useEffect(() => {
        for (const { id, conversation } of unwritten) if (threads.some(row => conversation === foremanThreadUid(row.id))) void updateKeptRecording(id, { unwritten: false })
    }, [unwritten, threads])
    // Back on one, read and found empty: it is a draft as before it was left.
    useEffect(() => {
        if (inThread && empty && draftId !== sessionId && waitsIn(sessionId)) onDraftAgain()
    }, [inThread, empty, draftId, sessionId, waitsIn, onDraftAgain])
    const forgetVoicesOf = useCallback(
        (closed: SessionTab[]) => {
            const uids = closed.flatMap(tab => (tab.id && waitsIn(tab.id) ? foremanThreadUid(tab.id) : []))
            if (uids.length > 0) void dropKeptRecordings(({ conversation }) => uids.includes(conversation))
        },
        [waitsIn]
    )

    // The store keeps a single draft: a "New conversation" left before anything was written in it has nothing
    // to reopen, so its tab goes with it.
    const blankDraftOnScreen = useRef<string | null>(null)
    useEffect(() => {
        // Until the surface is known no thread is on screen: going back to General then would be taken for
        // a pick once the thread came back, and would write over the tab left on this device.
        if (!hasThreads) return
        if (workspaceId !== undefined && restoredFor.current !== storageKey) {
            restoredFor.current = storageKey
            if (leftOnLoad && !inThread) {
                restoreRequest.current = threadOpenRequest + 1
                onOpenThread(leftOnLoad)
                return
            }
        }
        const leftDraft = blankDraftOnScreen.current
        if (leftDraft && leftDraft !== sessionId && !waitsIn(leftDraft)) {
            const index = tabs.findIndex(tab => !isGeneralTab(tab) && tab.id === leftDraft)
            if (index !== -1) closeTab(index)
        }
        if (inThread) openTab(sessionId, untitled)
        else selectTab(0)
    }, [hasThreads, workspaceId, storageKey, leftOnLoad, inThread, sessionId, untitled, tabs, threadOpenRequest, openTab, selectTab, closeTab, onOpenThread, waitsIn])
    useEffect(() => {
        blankDraftOnScreen.current = inThread && blankDraft ? sessionId : null
    }, [inThread, blankDraft, sessionId])

    // A draft the list showed once is written down: the list reads empty while the column is closed,
    // which would close its tab on every device (RER-1653).
    const [listedDraft, setListedDraft] = useState<string | null>(null)
    if (draftId && listedDraft !== draftId && rowById.has(draftId)) setListedDraft(draftId)
    // Never read from the list alone: it arrives after the tabs, and holds only the latest threads.
    const syncable = useCallback((id: string) => !waitsIn(id) && (id !== draftId || rowById.has(id) || id === listedDraft), [draftId, rowById, listedDraft, waitsIn])
    const { resume, dismiss, stay, pickGeneral } = useOpenChatsSync({ agentId: FOREMAN_AGENT_ID, storageKey, tabs: sessionTabs, onScreen: onScreen && recordingsRead, syncable, generalPickedByTab: false, onShowGeneral })

    useEffect(() => {
        if (threadOpenRequest > 0 && threadOpenRequest !== restoreRequest.current) stay()
    }, [threadOpenRequest, stay])

    const showGeneral = useCallback(() => {
        pickGeneral()
        onShowGeneral()
    }, [pickGeneral, onShowGeneral])

    const show = useCallback(
        (index: number) => {
            const id = tabs[index]?.id
            if (index === 0 || !id) showGeneral()
            else onOpenThread(id)
        },
        [tabs, showGeneral, onOpenThread]
    )

    const close = useCallback(
        (index: number) => {
            if (isGeneralTab(tabs[index])) return
            if (index === activeIndex) {
                const rest = tabs.filter((_, i) => i !== index)
                const next = rest[Math.min(index, rest.length - 1)]
                if (!next?.id || isGeneralTab(next)) showGeneral()
                else onOpenThread(next.id)
            }
            forgetVoicesOf([tabs[index]])
            closeTab(index)
        },
        [tabs, activeIndex, showGeneral, onOpenThread, closeTab, forgetVoicesOf]
    )

    // The store says which conversation is on screen: the one kept is shown before the others close.
    const closeOthers = useCallback(
        (index: number, stays: (tab: SessionTab) => boolean) => {
            if (index !== activeIndex) show(index)
            forgetVoicesOf(tabs.filter((tab, i) => i !== index && !stays(tab)))
            closeOtherTabs(index, stays)
        },
        [tabs, activeIndex, show, closeOtherTabs, forgetVoicesOf]
    )

    // A thread older than the list opens unnamed, and its row brings its title a moment later: read, not
    // changed. The draft is left out, for the title Rerun gives it is a change.
    const unreadIds = tabs.flatMap(tab => (tab.id && !isGeneralTab(tab) && tab.id !== draftId && !rowById.has(tab.id) ? tab.id : []))
    const titlesRead = `${hubRevision}:${threadListRead}:${unreadIds.join()}`

    return { tabs, activeIndex, rowById, waitsIn, show, close, closeOthers, move: moveTab, showGeneral, updateTabTitle, titlesRead, resume, dismissResume: dismiss }
}

export type ForemanTabs = ReturnType<typeof useForemanTabs>
