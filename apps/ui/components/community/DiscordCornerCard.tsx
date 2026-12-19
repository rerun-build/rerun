'use client'

import { isWhiteLabel } from '@rerun/contracts'
import { buttonVariants, useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { CornerCard } from '@/components/layout/CornerCard'
import { useMobileAppNudgeShown } from '@/components/mobile-app/MobileAppNudge'
import { openSignInPage } from '@/lib/desktop-shell/service-sign-in'
import { closeDiscordCard, discordCardAway, joinDiscordCard } from '@/lib/discord-card'
import { cn } from '@/lib/utils'
import { cornerEntries, useChangelogStore } from '@/stores/changelog.store'
import { useRewindStore } from '@/stores/rewind.store'

export const DISCORD_INVITE_URL = 'https://discord.gg/cJUUgdTg5p'

type DiscordCornerCardProps = {
    onJoin: () => void
    onDismiss: () => void
    className?: string
}

// Discord's own colours: the card speaks for Discord, not for the state of anything in Rerun.
const BLURPLE = '#5865F2'
const BANNER_BACKGROUND = `repeating-linear-gradient(135deg, rgb(255 255 255 / 0.1) 0 14px, transparent 14px 28px), linear-gradient(135deg, #8C95FF 0%, ${BLURPLE} 50%, #3C45C0 100%)`

function DiscordLogo({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
            <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.211.375-.445.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.618-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.1.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
        </svg>
    )
}

// The invitation to Rerun's Discord, perched with the other corner cards until joined or closed. The
// whole card is the button that opens it: the "Join" inside only shows where to click.
function DiscordCornerCard({ onJoin, onDismiss, className }: DiscordCornerCardProps) {
    const t = useTranslations('layout.discordCard')
    const brand = useBrand()
    return (
        <CornerCard onOpen={onJoin} onDismiss={onDismiss} dismissLabel={t('dismiss')} className={className}>
            <span className="flex aspect-[2.4/1] items-center justify-center text-white" style={{ backgroundColor: BLURPLE, backgroundImage: BANNER_BACKGROUND }}>
                <span className="flex size-16 -rotate-6 items-center justify-center rounded-2xl border border-white/45 bg-white/20 shadow-[0_8px_20px_rgb(0_0_0/0.18),inset_0_1px_0_rgb(255_255_255/0.5)] backdrop-blur-md">
                    <DiscordLogo className="size-[55%]" />
                </span>
            </span>
            <span className="flex items-center gap-3 p-3">
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-balance text-foreground">{t('title')}</span>
                    <span className="block text-xs text-muted-foreground">{t('description', { brand: brand.name })}</span>
                </span>
                <span className={cn(buttonVariants({ variant: 'default', size: 'xs' }), 'pointer-events-none')}>{t('join')}</span>
            </span>
        </CornerCard>
    )
}

// It speaks last, once the corner has settled: the changelog's feed is read only once nothing holds the
// screen (the onboarding, the phone wall, a deep link), then the Rewind and the mobile app's nudge have
// answered. From there, only while none of them has something to show.
function useCornerFree(): boolean {
    const fed = useChangelogStore(s => s.side !== null)
    const whatsNew = useChangelogStore(s => cornerEntries(s).length > 0)
    const rewindSettled = useRewindStore(s => s.settled)
    const rewind = useRewindStore(s => s.year !== null && s.cornerShown)
    const mobileApp = useMobileAppNudgeShown()
    return fed && rewindSettled && mobileApp === false && !whatsNew && !rewind
}

// Joined, it never comes back; closed with the cross, it comes back two weeks later, until joined.
export function DiscordInviteCornerCard({ className }: { className?: string }) {
    const brand = useBrand()
    const awayBefore = useClientValue(() => discordCardAway(new Date()), true)
    const [closed, setClosed] = useState(false)
    const cornerFree = useCornerFree()
    if (isWhiteLabel(brand) || awayBefore || closed || !cornerFree) return null
    const close = () => {
        closeDiscordCard(new Date())
        setClosed(true)
    }
    const join = () => {
        joinDiscordCard()
        setClosed(true)
        openSignInPage(DISCORD_INVITE_URL)
    }
    return <DiscordCornerCard onJoin={join} onDismiss={close} className={className} />
}
