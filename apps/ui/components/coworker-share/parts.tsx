'use client'

import type { CoworkerShareFormat } from '@rerun/contracts'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { createContext, use } from 'react'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import { peakHour, type CoworkerShareApp, type CoworkerShareCardId, type CoworkerShareStats } from '@/lib/coworker-share/stats'

// A card is a picture, painted in the coworker's own colour: its inks are hex, not theme tokens.
export const INK = '#0b0b10'
export const PAPER = '#ffffff'

// Sizes are in `--u`, 1 % of the story's width: the same card reads the same in the sheet's
// carousel, on the public page and at 1080 px.
export const u = (n: number) => `calc(var(--u) * ${n})`

export const tint = (color: string, share: number, toward = PAPER) => `color-mix(in oklab, ${color} ${share}%, ${toward})`


export type CardContentProps = { card: CoworkerShareCardId; stats: CoworkerShareStats; format: CoworkerShareFormat }

// The pixels of one `--u`, for what is drawn in pixels (the buddy).
export const UnitPx = createContext(3.6)

export const SHARED_APPS = 4
export const WEEK_HOURS = 35

export function colorOf(stats: CoworkerShareStats) {
    return stats.look.color ?? '#5b3dff'
}

export function ScaledBuddy({ stats, share, facing = 'left' }: { stats: Pick<CoworkerShareStats, 'agentId' | 'look'>; share: number; facing?: 'left' | 'right' }) {
    const unit = use(UnitPx)
    return (
        <span className="inline-flex items-center justify-center" style={{ width: u(share), height: u(share) }}>
            <AgentBuddy agentId={stats.agentId} look={stats.look} size={Math.max(8, Math.round(share * unit))} facing={facing} animated={false} />
        </span>
    )
}

export function Signature({ link }: { link?: string }) {
    const brand = useBrand()
    return (
        <div className="flex items-center justify-between" style={{ gap: u(3), color: INK }}>
            <span className="flex items-center" style={{ gap: u(2) }}>
                <BrandLogo compact style={{ width: u(6), height: u(6) }} />
                <span style={{ fontSize: u(3.4), fontWeight: 600, letterSpacing: '-0.01em' }}>{brand.name}</span>
            </span>
            <span dir="ltr" style={{ fontSize: u(3), fontWeight: 500, opacity: 0.75 }}>
                {link ?? hostOf(brand.appUrl)}
            </span>
        </div>
    )
}

function hostOf(appUrl: string | null) {
    return appUrl ? new URL(appUrl).host : 'rerun.build'
}

export function AppLogoTile({ app, size }: { app: CoworkerShareApp; size: number }) {
    return (
        <span className="flex shrink-0 items-center justify-center bg-white ring-1 ring-black/10" style={{ width: u(size), height: u(size), borderRadius: u(size * 0.24), padding: u(size * 0.2) }}>
            <img src={app.logo} alt={app.name} className="size-full object-contain" />
        </span>
    )
}

export function HourBars({ hourly, color, rest, height }: { hourly: number[]; color: string; rest: string; height: number }) {
    const max = Math.max(...hourly, 1)
    const peak = peakHour(hourly)
    return (
        <div className="flex w-full items-end" style={{ height: u(height), gap: u(0.6) }}>
            {hourly.map((runs, hour) => (
                <span key={hour} className="flex-1 rounded-full" style={{ height: `${Math.max(6, (runs / max) * 100)}%`, background: hour === peak ? color : rest }} />
            ))}
        </div>
    )
}

export function HourScale({ color }: { color: string }) {
    return (
        <div dir="ltr" className="flex w-full justify-between" style={{ fontSize: u(2.6), color, marginTop: u(1.5) }}>
            {[0, 6, 12, 18, 23].map(hour => (
                <span key={hour}>{hour} h</span>
            ))}
        </div>
    )
}

// The shared coworker in the middle, two of its teammates beside it.
export function InviteCrew({ stats, size }: { stats: CoworkerShareStats; size: number }) {
    const side = (seed: string) => ({ agentId: `${stats.agentId}:${seed}`, look: {} })
    return (
        <div className="flex items-end justify-center">
            <span style={{ marginInlineEnd: u(-size * 0.16) }}>
                <ScaledBuddy stats={side('left')} share={size * 0.78} facing="right" />
            </span>
            <span className="relative z-10">
                <ScaledBuddy stats={stats} share={size} />
            </span>
            <span style={{ marginInlineStart: u(-size * 0.16) }}>
                <ScaledBuddy stats={side('right')} share={size * 0.78} />
            </span>
        </div>
    )
}

