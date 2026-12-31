'use client'

import { useState } from 'react'

import { tellSite, useSiteMessage } from '@/lib/demo/site-frame'

import { TourEnd } from './TourEnd'
import { TourStop } from './TourStop'
import { useTour } from './useTour'

type StartTour = { type: 'site-tour-start'; zoom?: number }

const askTrial = () => tellSite({ type: 'site-tour-trial' })

function Walk({ zoom, onEnd, onLeave }: { zoom: number; onEnd: () => void; onLeave: () => void }) {
    return <TourStop tour={useTour({ onEnd, onLeave })} zoom={zoom} />
}

/** The tour of the demo, started by the button the site lays over the hero's screen. */
export function DemoTour() {
    const [run, setRun] = useState<{ zoom: number; ended: boolean; key: number } | null>(null)
    useSiteMessage<StartTour>('site-tour-start', ({ zoom = 1 }) => setRun(held => ({ zoom, ended: false, key: (held?.key ?? 0) + 1 })))
    if (!run) return null
    const leave = () => {
        setRun(null)
        tellSite({ type: 'site-tour-left' })
    }
    if (run.ended) return <TourEnd zoom={run.zoom} onLeave={leave} onTrial={askTrial} />
    return <Walk key={run.key} zoom={run.zoom} onEnd={() => setRun({ ...run, ended: true })} onLeave={leave} />
}
