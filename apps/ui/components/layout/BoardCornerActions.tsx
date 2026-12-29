'use client'

import { useEffect, useRef } from 'react'

import { DiscordInviteCornerCard } from '@/components/community/DiscordCornerCard'
import { WhatsNewCornerCard } from '@/components/changelog/WhatsNewCorner'
import { MachineUpdateCard } from '@/components/machine/MachineUpdate'
import { RewindCornerCard } from '@/components/rewind/RewindEntry'
import { MobileAppCornerCard } from '@/components/mobile-app/MobileAppNudge'
import { GettingStartedPill } from '@/components/foreman/getting-started/GettingStartedPill'
import { WorkspaceInbox } from '@/components/notifications/WorkspaceInbox'

// The bottom is not always the bottom: the cookie banner is `fixed bottom-0 z-60` on mobile, so the
// buttons sit on the inset it publishes, like the bar they align with. The row publishes its width:
// the Foreman orb, parked in this corner, sits just to its right.
export function BoardCornerActions() {
    const rowRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const row = rowRef.current
        if (!row) return
        const root = document.documentElement
        const observer = new ResizeObserver(() => root.style.setProperty('--board-corner-width', `${row.offsetWidth}px`))
        observer.observe(row)
        return () => {
            observer.disconnect()
            root.style.removeProperty('--board-corner-width')
        }
    }, [])

    return (
        // The Foreman's orb sits right of the row, on the same level: once the inbox opens into a card, the
        // card goes over it, or the orb hides the buttons at the end of its footer on a phone.
        // The row hides the perched cards itself: a group variant of `has` on the child compiles to a
        // `:has()` inside `:is()`, which restyles the whole page on every insertion (RER-1372).
        <div ref={rowRef} className="absolute bottom-[calc(1rem+var(--chrome-bottom-inset))] start-4 z-40 flex items-center gap-2 has-[[data-inbox-card]]:z-[41] has-[[data-inbox-card],[data-inbox-announcement]]:[&>[data-corner-cards]]:hidden">
            {/* Perched where the inbox announces an arrival: it gives way while the inbox speaks. No room
                for it on a phone, where the menu keeps the updates. */}
            <div data-corner-cards className="absolute bottom-full start-0 flex flex-col gap-2 pb-2 empty:hidden max-sm:hidden">
                <MachineUpdateCard />
                <RewindCornerCard />
                <WhatsNewCornerCard />
                <MobileAppCornerCard />
                <DiscordInviteCornerCard />
            </div>
            <WorkspaceInbox />
            <GettingStartedPill />
        </div>
    )
}
