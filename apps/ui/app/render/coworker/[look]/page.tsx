import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { CSSProperties } from 'react'

import { brandPalette } from '@rerun/contracts'
import { Orb } from '@rerun/ui/foreman'
import { AgentBuddy, FrontBuddy } from '@rerun/ui/iso-grid'

import { OgReadyMarker } from '@/components/og/OgReadyMarker'
import { BARE_PARAM, bareSideOf, PORTRAIT_SIZE, portraitOfSlug } from '@/lib/og/coworker-portrait'

// Rendering surface for the screenshot service: a coworker's portrait as a phone shows it beside a
// push, cropped to a circle. Opaque to the edge: a phone paints a transparent corner black or white.
export const metadata: Metadata = {
    title: 'Coworker portrait',
    robots: { index: false, follow: false },
}

const ORB_COLOR = '#4d34f7'
// The face of the coworker lists, as large as the circle holds with its corners and its fur.
const FACE_SIZE = 88
const ORB_SIZE = PORTRAIT_SIZE * 0.66
// Alone, it fills the capture: there is no circle to fit in. An email shows it small: the buddy drawn for
// that size, whose face is larger, then scaled up.
const BARE_BUDDY_SIZE = 36
const BARE_BUDDY_SCALE = PORTRAIT_SIZE / BARE_BUDDY_SIZE
const BARE_ORB_SIZE = PORTRAIT_SIZE * 0.84

// The portrait is one picture for both themes: the body keeps its light one's tone whatever the page's.
const BUDDY_BODY = { '--iso-buddy-mascot-body': '#4a4e5c' } as CSSProperties
// Alone on the dark card of an email, that tone would melt into it.
const BARE_BODY = { '--iso-buddy-mascot-body': '#8d93a6' } as CSSProperties

export default async function CoworkerPortraitPage({ params, searchParams }: { params: Promise<{ look: string }>; searchParams: Promise<{ [param: string]: string | undefined }> }) {
    const portrait = portraitOfSlug((await params).look)
    if (!portrait) notFound()

    const bare = bareSideOf((await searchParams)[BARE_PARAM])
    if (portrait.kind === 'initials') return <InitialsPortrait letters={portrait.letters} color={portrait.color} bare={bare !== null} />
    const color = portrait.kind === 'foreman' ? ORB_COLOR : portrait.look.color

    return (
        <main
            className="flex items-center justify-center overflow-hidden"
            style={{ ...(bare ? BARE_BODY : BUDDY_BODY), width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, background: bare ? 'transparent' : `color-mix(in srgb, ${color}, white 82%)` }}
        >
            {/* The dev overlay renders in the corner of the viewport, so it lands inside the capture. */}
            <style>{`nextjs-portal{display:none}${bare ? 'html,body{background:transparent!important}' : ''}`}</style>
            {portrait.kind === 'foreman' ? (
                <Orb size={bare ? BARE_ORB_SIZE : ORB_SIZE} paused facing={bare ?? undefined} />
            ) : bare ? (
                <div style={{ transform: `scale(${BARE_BUDDY_SCALE})` }}>
                    <AgentBuddy agentId="portrait" look={portrait.look} size={BARE_BUDDY_SIZE} animated={false} facing={bare} />
                </div>
            ) : (
                <FrontBuddy agentId="portrait" look={portrait.look} size={FACE_SIZE} framing="block" alive={false} />
            )}
            <OgReadyMarker />
        </main>
    )
}

// A coworker of a white label workspace without a picture: its initials on its organization's colour,
// to the edge for a phone to crop, in a disc alone beside an email's message.
function InitialsPortrait({ letters, color, bare }: { letters: string; color: string | null; bare: boolean }) {
    const { brand, brandInk } = brandPalette(color).light
    return (
        <main className="flex items-center justify-center overflow-hidden" style={{ width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, background: bare ? 'transparent' : brand }}>
            <style>{`nextjs-portal{display:none}${bare ? 'html,body{background:transparent!important}' : ''}`}</style>
            <span className={bare ? 'flex size-full items-center justify-center rounded-full' : 'contents'} style={bare ? { background: brand } : undefined}>
                <span className="font-semibold" style={{ color: brandInk, fontSize: PORTRAIT_SIZE * 0.4, lineHeight: 1 }}>
                    {letters}
                </span>
            </span>
            <OgReadyMarker />
        </main>
    )
}
