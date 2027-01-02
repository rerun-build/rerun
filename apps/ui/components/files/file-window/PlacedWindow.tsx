'use client'

import { type ReactNode, useState } from 'react'

import type { WindowSize } from '@/components/browser/FloatingWindow'

import { placeBesideChat, type WindowPlace } from './placement'

type PlacedWindowProps = { name: string; narrow: boolean; from: HTMLElement | null; slot: number; size?: WindowSize; children: (place: WindowPlace) => ReactNode }

// Its place is read once, from the chat it was first opened in: the person moves it from there.
// A phone shows it full width from the top, over the thread and never over the composer.
export function PlacedWindow({ name, narrow: narrowNow, from, slot, size, children }: PlacedWindowProps) {
    const [narrow] = useState(narrowNow)
    const [place] = useState(() => placeBesideChat({ from, slot, narrow, size }))
    return (
        <div data-floating-window={name} className={narrow ? 'absolute inset-x-3 top-14 flex items-start [&>section]:pointer-events-auto' : 'absolute top-0 left-0 flex items-start [&>section]:pointer-events-auto'}>
            {children(place)}
        </div>
    )
}
