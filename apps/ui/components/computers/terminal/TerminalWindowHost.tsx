'use client'

import { useIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence } from 'motion/react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

import type { WindowSize } from '@/components/browser/FloatingWindow'
import { PlacedWindow } from '@/components/files/file-window/PlacedWindow'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { TerminalWindow } from './TerminalWindow'
import { TerminalWindowContext } from './TerminalWindowContext'
import { useTerminalWindow } from './useTerminalWindow'

const SIZE: WindowSize = { width: 480, height: 430 }

// Gives the app under it the window its terminals open in, drawn among the files and the links.
export function TerminalWindowHost({ children }: { children: ReactNode }) {
    const { opened, layer, open, close, show, fold, addShell, closeSession, setStatus } = useTerminalWindow()
    const spot = useBrowserWindowsStore(state => state.hosted.terminals)
    const narrow = useIsMobile()

    const closeAndReturnFocus = () => {
        const held = layer?.contains(document.activeElement)
        close()
        if (held && opened?.returnTo instanceof HTMLElement) opened.returnTo.focus({ preventScroll: true })
    }

    return (
        <TerminalWindowContext value={open}>
            {children}
            {layer &&
                createPortal(
                    <AnimatePresence>
                        {opened && spot && (
                            // Never mounted anew while it is open, a phone turned on its side included: its shells would end.
                            <PlacedWindow key="terminals" name="terminals" narrow={narrow} from={opened.from} slot={spot.slot} size={SIZE}>
                                {place => (
                                    <TerminalWindow
                                        place={place}
                                        zIndex={spot.z}
                                        sessions={opened.sessions}
                                        activeId={opened.activeId}
                                        focusKey={opened.focusKey}
                                        onActiveChange={show}
                                        onNewShell={() => addShell(opened.sessions.find(({ id }) => id === opened.activeId) ?? opened.sessions[0])}
                                        onCloseSession={closeSession}
                                        onStatus={setStatus}
                                        onClose={closeAndReturnFocus}
                                        onFocus={() => useBrowserWindowsStore.getState().raiseHosted('terminals')}
                                        minimized={opened.minimized}
                                        onMinimizedChange={fold}
                                    />
                                )}
                            </PlacedWindow>
                        )}
                    </AnimatePresence>,
                    layer
                )}
        </TerminalWindowContext>
    )
}
