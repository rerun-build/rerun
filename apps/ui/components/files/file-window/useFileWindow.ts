'use client'

import { useCallback, useEffect, useState } from 'react'

import { FLOATING_LAYER_ID } from '@/components/browser/floating-layer'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'
import { useForemanStore } from '@/stores/foreman.store'

import type { OpenFileRequest, WindowedFile } from './FileWindowContext'

// `openedAt`: when the file was last opened, which shows it as it is by then.
export type OpenedFile = WindowedFile & { openedAt: number }

type OpenFileWindow = {
    files: OpenedFile[]
    activeUrl: string
    minimized: boolean
    from: HTMLElement | null
    // What had the focus when the last file opened, which gets it back.
    returnTo: Element | null
    // Bumped when the window takes the focus.
    focusKey: number
}

// One window for every file opened, each on its own tab, whichever message or coworker it came from.
export function useFileWindow() {
    const [opened, setOpened] = useState<OpenFileWindow | null>(null)
    const [layer, setLayer] = useState<HTMLElement | null>(null)

    const open = useCallback(({ file, from }: OpenFileRequest) => {
        const returnTo = document.activeElement
        const entry = { ...file, openedAt: Date.now() }
        useBrowserWindowsStore.getState().raiseHosted('files')
        setLayer(document.getElementById(FLOATING_LAYER_ID) ?? document.body)
        setOpened(current => {
            const files = current?.files ?? []
            const known = files.find(({ rawUrl }) => rawUrl === file.rawUrl)
            return {
                files: known ? files.map(other => (other === known ? entry : other)) : [...files, entry],
                activeUrl: file.rawUrl,
                minimized: false,
                from: current?.from ?? from,
                returnTo,
                focusKey: (current?.focusKey ?? 0) + 1,
            }
        })
    }, [])

    const close = useCallback(() => {
        useBrowserWindowsStore.getState().dropHosted('files')
        setOpened(null)
    }, [])

    // Signing in to another account without reloading leaves nothing of the previous one on screen.
    useEffect(() => useForemanStore.subscribe((state, previous) => state.accountSwitches !== previous.accountSwitches && close()), [close])
    useEffect(() => () => useBrowserWindowsStore.getState().dropHosted('files'), [])

    const patch = (change: Partial<Pick<OpenFileWindow, 'activeUrl' | 'minimized'>>) => setOpened(current => current && { ...current, ...change })
    const closeFile = (rawUrl: string) =>
        setOpened(current => {
            if (!current || current.files.length < 2) return current
            const index = current.files.findIndex(file => file.rawUrl === rawUrl)
            const files = current.files.filter(file => file.rawUrl !== rawUrl)
            const activeUrl = current.activeUrl === rawUrl ? files[Math.min(index, files.length - 1)].rawUrl : current.activeUrl
            return { ...current, files, activeUrl, focusKey: current.focusKey + 1 }
        })

    return { opened, layer, open, patch, close, closeFile }
}
