'use client'

import { brandIconToneFromUrl, isBrandIconSrc } from '@rerun/contracts'
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { PLAN_COLORS } from '@/components/connections/found-plans/FoundPlansGround'
import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { LinkedPair } from '@/components/ui/linked-pair'
import { ShaderBand } from '@/components/ui/shader-band'
import { categoryColors } from '@/components/vault/VaultAppsPage'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { BellIcon, ThumbsUpIcon, TriangleAlertIcon, UnplugIcon } from '@/lib/icons'
import { ALERT_HEAD_SIZE, type AlertHeadState } from '@/lib/og/alert-head'
import { cn } from '@/lib/utils'

// The head of an alert email about one account or one app (RER-1610), captured once by the screenshot
// service at the frame of the email's picture (/og/alert-head) and served as a still image: the grain
// stands still and the dots hold a trail of the signal.

// What the head is about, its app read off the catalogue: an AI account, an app, or nothing in
// particular (runs that failed, approvals waiting), which shows the state alone.
export type AlertHeadSubject = { kind: 'provider'; provider: string } | { kind: 'app'; icon: string | null; category: string } | { kind: 'state' }

const STATES: Record<AlertHeadState, { icon: ComponentType<{ className?: string }>; badge: string; colors: string[] }> = {
    signedOut: { icon: UnplugIcon, badge: 'bg-destructive', colors: ['#3b0d0d', '#ef4444', '#fca5a5', '#b91c1c'] },
    failed: { icon: TriangleAlertIcon, badge: 'bg-destructive', colors: ['#3b0d0d', '#ef4444', '#fca5a5', '#b91c1c'] },
    approval: { icon: ThumbsUpIcon, badge: 'bg-warning', colors: ['#2b1a05', '#f59e0b', '#fde68a', '#b45309'] },
    notice: { icon: BellIcon, badge: 'bg-warning', colors: ['#2b1a05', '#f59e0b', '#fde68a', '#b45309'] },
}

// The API keys wear the colours of the plan of the same house.
const SAME_HOUSE: Record<string, OfferedPlan> = { openai: 'codex', anthropic: 'claude', google: 'antigravity', azure: 'microsoft' }
const NEUTRAL = ['#18181b', '#52525b', '#a1a1aa', '#3f3f46']

function groundColors(subject: AlertHeadSubject, state: AlertHeadState): string[] {
    if (subject.kind === 'state') return STATES[state].colors
    if (subject.kind === 'app') return categoryColors(subject.category)
    return PLAN_COLORS[(SAME_HOUSE[subject.provider] ?? subject.provider) as OfferedPlan] ?? NEUTRAL
}

// The logo on white, the way the found-plans dialog shows a provider.
function WhiteTile({ subject, state, label }: { subject: AlertHeadSubject; state: AlertHeadState; label: string }) {
    const Glyph = STATES[state].icon
    // The badge already says the state: an app without a logo shows its initial rather than the same glyph twice.
    const initial = <span className="text-2xl font-semibold">{label.trim().charAt(0).toUpperCase()}</span>
    return (
        <span className="flex size-16 items-center justify-center rounded-2xl bg-white text-neutral-950 shadow-xl ring-1 ring-black/5">
            {subject.kind === 'provider' && <ProviderIcon provider={subject.provider} className="size-8" />}
            {subject.kind === 'app' && (isBrandIconSrc(subject.icon) ? <AppLogo src={subject.icon} fallback={initial} /> : initial)}
            {subject.kind === 'state' && <Glyph className="size-7" />}
        </span>
    )
}

// A logo that does not load leaves the app's initial rather than a broken image in a picture kept for good.
// It may fail before the page hydrates, when no error event is left to hear.
function AppLogo({ src, fallback }: { src: string; fallback: ReactNode }) {
    const ref = useRef<HTMLImageElement>(null)
    const [broken, setBroken] = useState(false)
    useEffect(() => {
        const image = ref.current
        if (image?.complete && image.naturalWidth === 0) setBroken(true)
    }, [])
    if (broken) return fallback
    // The tile is white whatever the theme, so a white mark is darkened here rather than through brandIconFilter.
    const filter = brandIconToneFromUrl(src) === 'light' ? 'brightness(0)' : undefined
    return <img ref={ref} src={src} alt="" onError={() => setBroken(true)} className="size-8 object-contain" style={{ filter }} />
}

// What went wrong, pinned to the corner of the tile; an alert about no app shows its state in the tile itself.
function Pinned({ state, show, children }: { state: AlertHeadState; show: boolean; children: ReactNode }) {
    const Glyph = STATES[state].icon
    return (
        <span className="relative flex">
            {children}
            {show && (
                <span className={cn('absolute -end-2 -bottom-2 flex size-7 items-center justify-center rounded-full text-white ring-4 ring-[#171717]', STATES[state].badge)}>
                    <Glyph className="size-3.5" />
                </span>
            )}
        </span>
    )
}

// The account or the app, linked to the brand by white dots, over a band in its colours: the head of
// the found-plans dialog. A white label shows its organization's icon on the right.
export function AlertEmailHead({ subject, state, label }: { subject: AlertHeadSubject; state: AlertHeadState; label: string }) {
    return (
        <div className="dark relative isolate flex items-center justify-center overflow-hidden bg-[#171717]" style={ALERT_HEAD_SIZE}>
            <ShaderBand colors={groundColors(subject, state)} still className="-z-10" />
            <LinkedPair
                label={label}
                still
                className="[--foreground:#fff] [--muted-foreground:#fff]"
                left={
                    <Pinned state={state} show={subject.kind !== 'state'}>
                        <WhiteTile subject={subject} state={state} label={label} />
                    </Pinned>
                }
                right={<BrandLogo size="xl" className="shadow-xl ring-1 ring-black/5" />}
            />
        </div>
    )
}
