'use client'

import { terminalKind, type TerminalTarget } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { FLOATING_LAYER_ID } from '@/components/browser/floating-layer'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'
import { useForemanStore } from '@/stores/foreman.store'

import type { OpenTerminalRequest } from './TerminalWindowContext'
import type { TerminalSession, TerminalStatus } from './types'

// `machine`: what a shell is called until it says its own name.
type OpenSession = TerminalSession & { machine: string }

type OpenTerminalWindow = {
    sessions: OpenSession[]
    activeId: string
    minimized: boolean
    from: HTMLElement | null
    returnTo: Element | null
    // Bumped when the terminal on screen takes the keyboard.
    focusKey: number
}

const keyOf = (target: TerminalTarget) => (target.kind === 'machine' ? 'machine' : `${target.computerId}:${target.jobId ?? ''}`)

// One window for every terminal opened, each on its own tab, whichever chat or computer it came from.
export function useTerminalWindow() {
    const [opened, setOpened] = useState<OpenTerminalWindow | null>(null)
    const [layer, setLayer] = useState<HTMLElement | null>(null)
    const count = useRef(0)

    const sessionOn = useCallback((target: TerminalTarget, title: string, machine: string): OpenSession => {
        count.current += 1
        return { id: `terminal-${count.current}`, target, title, machine, status: { state: 'connecting' } }
    }, [])

    const open = useCallback(
        ({ target, title, from }: OpenTerminalRequest) => {
            const returnTo = document.activeElement
            const created = sessionOn(target, title, title)
            useBrowserWindowsStore.getState().raiseHosted('terminals')
            setLayer(document.getElementById(FLOATING_LAYER_ID) ?? document.body)
            setOpened(current => {
                const known = current?.sessions.find(session => keyOf(session.target) === keyOf(target))
                return {
                    sessions: known ? current!.sessions : [...(current?.sessions ?? []), created],
                    activeId: (known ?? created).id,
                    minimized: false,
                    from: current?.from ?? from,
                    returnTo,
                    focusKey: (current?.focusKey ?? 0) + 1,
                }
            })
        },
        [sessionOn],
    )

    const close = useCallback(() => {
        useBrowserWindowsStore.getState().dropHosted('terminals')
        setOpened(null)
    }, [])

    // Signing in to another account without reloading leaves nothing of the previous one running.
    useEffect(() => useForemanStore.subscribe((state, previous) => state.accountSwitches !== previous.accountSwitches && close()), [close])
    useEffect(() => () => useBrowserWindowsStore.getState().dropHosted('terminals'), [])

    const show = (activeId: string) => setOpened(current => current && { ...current, activeId, focusKey: current.focusKey + 1 })
    const fold = (minimized: boolean) => setOpened(current => current && { ...current, minimized })

    // On the machine of the tab on screen, be it a job or a shell.
    const addShell = (from: TerminalSession) => {
        const { machine = from.title } = opened?.sessions.find(({ id }) => id === from.id) ?? {}
        const created = sessionOn(from.target.kind === 'machine' ? from.target : { kind: 'computer', computerId: from.target.computerId }, machine, machine)
        setOpened(current => current && { ...current, sessions: [...current.sessions, created], activeId: created.id, focusKey: current.focusKey + 1 })
    }
    const closeSession = (id: string) =>
        setOpened(current => {
            if (!current || current.sessions.length < 2) return current
            const index = current.sessions.findIndex(session => session.id === id)
            const sessions = current.sessions.filter(session => session.id !== id)
            const activeId = current.activeId === id ? sessions[Math.min(index, sessions.length - 1)].id : current.activeId
            return { ...current, sessions, activeId, focusKey: current.focusKey + 1 }
        })
    const setStatus = (id: string, status: TerminalStatus) =>
        setOpened(
            current =>
                current && {
                    ...current,
                    sessions: current.sessions.map(session => (session.id === id ? { ...session, status, title: status.state === 'live' && terminalKind(session.target) === 'shell' ? status.title : session.title } : session)),
                },
        )

    return { opened, layer, open, close, show, fold, addShell, closeSession, setStatus }
}
