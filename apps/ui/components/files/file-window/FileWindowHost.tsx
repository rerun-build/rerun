'use client'

import { useIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence } from 'motion/react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { createPortal } from 'react-dom'

import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { FileWindow } from './FileWindow'
import { FileWindowContext } from './FileWindowContext'
import { placeBesideChat } from './placement'
import { useFileWindow } from './useFileWindow'

// Gives the chats under it the window their files open in, drawn among the windows of the links.
export function FileWindowHost({ children }: { children: ReactNode }) {
    const { opened, layer, open, patch, close, closeFile } = useFileWindow()
    const spot = useBrowserWindowsStore(state => state.fileWindow)
    const narrow = useIsMobile()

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
                            <PlacedFileWindow
                                key={narrow ? 'narrow' : 'wide'}
                                narrow={narrow}
                                from={opened.from}
                                slot={spot.slot}
                                zIndex={spot.z}
                                files={opened.files}
                                activeUrl={opened.activeUrl}
                                focusKey={opened.focusKey}
                                onActiveChange={activeUrl => patch({ activeUrl })}
                                onCloseFile={closeFile}
                                onClose={closeAndReturnFocus}
                                onFocus={useBrowserWindowsStore.getState().raiseFileWindow}
                                minimized={opened.minimized}
                                onMinimizedChange={minimized => patch({ minimized })}
                            />
                        )}
                    </AnimatePresence>,
                    layer
                )}
        </FileWindowContext>
    )
}

type PlacedFileWindowProps = Omit<ComponentProps<typeof FileWindow>, 'place'> & { narrow: boolean; from: HTMLElement | null; slot: number }

// Its place is read once, from the chat the first file was opened in: the person moves it from there.
// A phone shows it full width from the top, over the thread and never over the composer.
function PlacedFileWindow({ narrow, from, slot, ...window }: PlacedFileWindowProps) {
    const [place] = useState(() => placeBesideChat({ from, slot, narrow }))
    return (
        <div data-floating-window="files" className={narrow ? 'absolute inset-x-3 top-14 flex items-start [&>section]:pointer-events-auto' : 'absolute top-0 left-0 flex items-start [&>section]:pointer-events-auto'}>
            <FileWindow {...window} place={place} />
        </div>
    )
}
