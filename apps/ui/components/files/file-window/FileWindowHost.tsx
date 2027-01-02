'use client'

import { useIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence } from 'motion/react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { FileWindow } from './FileWindow'
import { FileWindowContext } from './FileWindowContext'
import { PlacedWindow } from './PlacedWindow'
import { useFileWindow } from './useFileWindow'

// Gives the chats under it the window their files open in, drawn among the windows of the links.
export function FileWindowHost({ children }: { children: ReactNode }) {
    const { opened, layer, open, patch, close, closeFile } = useFileWindow()
    const spot = useBrowserWindowsStore(state => state.hosted.files)
    const narrow = useIsMobile()
    const raise = () => useBrowserWindowsStore.getState().raiseHosted('files')

    const closeAndReturnFocus = () => {
        const held = layer?.contains(document.activeElement)
        close()
        if (held && opened?.returnTo instanceof HTMLElement) opened.returnTo.focus({ preventScroll: true })
    }

    return (
        <FileWindowContext value={open}>
            {children}
            {layer &&
                createPortal(
                    <AnimatePresence>
                        {opened && spot && (
                            <PlacedWindow key={narrow ? 'narrow' : 'wide'} name="files" narrow={narrow} from={opened.from} slot={spot.slot}>
                                {place => (
                                    <FileWindow
                                        place={place}
                                        zIndex={spot.z}
                                        files={opened.files}
                                        activeUrl={opened.activeUrl}
                                        focusKey={opened.focusKey}
                                        onActiveChange={activeUrl => patch({ activeUrl })}
                                        onCloseFile={closeFile}
                                        onClose={closeAndReturnFocus}
                                        onFocus={raise}
                                        minimized={opened.minimized}
                                        onMinimizedChange={minimized => patch({ minimized })}
                                    />
                                )}
                            </PlacedWindow>
                        )}
                    </AnimatePresence>,
                    layer
                )}
        </FileWindowContext>
    )
}
