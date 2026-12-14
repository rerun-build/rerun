'use client'

import { FestiveProvider } from '@rerun/ui/festive'
import type { ReactNode } from 'react'

import { Snowfall } from '@/components/festive/Snowfall'
import { useHolidayTheme } from '@/lib/festive/holiday-theme'

// The holidays' dress of one window: every coworker in a Santa hat, the Chief of Staff as Santa, and in
// the main window the snow.
export function HolidayTheme({ snow = false, children }: { snow?: boolean; children: ReactNode }) {
    const dressed = useHolidayTheme()
    return (
        <FestiveProvider dressed={dressed}>
            {children}
            {dressed && snow && <Snowfall />}
        </FestiveProvider>
    )
}
