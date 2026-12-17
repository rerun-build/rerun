'use client'

import { detectMobileOs, mobileAppSnoozed } from '@rerun/contracts'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { ChromePill } from '@rerun/ui/chrome'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { CornerCard } from '@/components/layout/CornerCard'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Smartphone } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useMobileAppStore } from '@/stores/mobile-app.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'

import { MobileAppQr } from './MobileAppQr'
import { useMobileApps } from './useMobileApps'

// Rerun Cloud publishes the mobile app on the stores, and an organization its own once Rerun's team did:
// offered on a computer, in the desktop app and on a phone alike.
export function useOfferMobileApp() {
    const apps = useMobileApps()
    return RERUN_CLOUD && apps !== null
}

// The nudges speak to a computer, to someone who never opened the app: on a phone the person is
// already where the app would take them.
function useNudgeAsked() {
    const offer = useOfferMobileApp()
    const computer = useClientValue(() => detectMobileOs(navigator.userAgent) === null, false)
    return offer && computer
}

export function useNudgeMobileApp() {
    const asked = useNudgeAsked()
    const loadNudge = useMobileAppStore(s => s.loadNudge)
    const nudge = useMobileAppStore(s => s.nudge)
    useEffect(() => {
        if (asked) loadNudge()
    }, [asked, loadNudge])
    return asked && nudge !== null && !nudge.usedApp
}

// Past the onboarding, a workspace with coworkers, one of them working or with something just
// delivered. Once seen, it holds until the page reloads: the card does not blink at each run's end.
function useActiveUse() {
    const onboarded = useForemanStore(s => s.funnel === 'companion')
    const hasCoworkers = useBoardStore(s => s.agents.length > 0)
    const working = useBoardStore(s => s.sessions.some(session => session.status === 'working'))
    const delivered = useUnseenRunsStore(s => s.runs.length > 0)
    const active = onboarded && hasCoworkers && (working || delivered)
    const [seen, setSeen] = useState(false)
    if (active && !seen) setSeen(true)
    return active || seen
}

// The card of the board's corner and the pill of the Simple list: only while Rerun is in use, and
// not while the person has put the offer away.
function useNudgeNow() {
    const nudged = useNudgeMobileApp()
    const activeUse = useActiveUse()
    const snoozedUntil = useMobileAppStore(s => s.nudge?.snoozedUntil ?? null)
    const snoozed = useClientValue(() => mobileAppSnoozed(snoozedUntil, Date.now()), true)
    return nudged && activeUse && !snoozed
}

// For the cards that give way to the nudge: null while the hub has not said whether the app was used.
export function useMobileAppNudgeShown(): boolean | null {
    const asked = useNudgeAsked()
    const answered = useMobileAppStore(s => s.nudge !== null)
    const shown = useNudgeNow()
    return asked && !answered ? null : shown
}

function openFromNudge() {
    const store = useMobileAppStore.getState()
    store.snoozeNudge()
    store.openMobileApp()
}

// In the workspace menu, in a section of its own: the menu shows it only where useNudgeMobileApp says so.
export function MobileAppMenuItem() {
    const t = useTranslations('layout.mobileAppNudge')
    const tApp = useTranslations('layout.mobileApp')
    const openMobileApp = useMobileAppStore(s => s.openMobileApp)
    const apps = useMobileApps()
    if (!apps) return null
    return (
        <DropdownMenuItem onSelect={openMobileApp} className="gap-2.5 p-1.5">
            <MobileAppQr url={apps.qrUrl} label={tApp('qrLabel')} className="w-10 rounded-md p-0.5" />
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{t('menuTitle')}</span>
                <span className="block truncate text-xs text-muted-foreground">{t('scanShort')}</span>
            </span>
        </DropdownMenuItem>
    )
}

// At the foot of the settings' list, above the person: the QR code is already there to scan.
export function MobileAppSettingsCard() {
    const t = useTranslations('layout.mobileAppNudge')
    const tApp = useTranslations('layout.mobileApp')
    const openMobileApp = useMobileAppStore(s => s.openMobileApp)
    const apps = useMobileApps()
    if (!useNudgeMobileApp() || !apps) return null
    return (
        <div className="shrink-0 px-2 pb-2">
            <button type="button" onClick={openMobileApp} className="flex w-full items-center gap-2.5 rounded-lg border bg-card p-2 text-start transition-colors hover:bg-accent/40">
                <MobileAppQr url={apps.qrUrl} label={tApp('qrLabel')} className="w-11 rounded-md" />
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">{t('menuTitle')}</span>
                    <span className="block text-xs text-muted-foreground">{t('scanShort')}</span>
                </span>
            </button>
        </div>
    )
}

// Beside the checklist and the offer, at the foot of the Simple view's list.
export function MobileAppPill() {
    const t = useTranslations('layout.mobileAppNudge')
    if (!useNudgeNow()) return null
    return (
        <ChromePill start="icon" onClick={openFromNudge}>
            <Smartphone className="size-4 text-muted-foreground" />
            {t('action')}
        </ChromePill>
    )
}

// Perched in the board's corner with the updates, until opened or closed.
export function MobileAppCornerCard({ className }: { className?: string }) {
    const t = useTranslations('layout.mobileAppNudge')
    const tApp = useTranslations('layout.mobileApp')
    const snoozeNudge = useMobileAppStore(s => s.snoozeNudge)
    const apps = useMobileApps()
    if (!useNudgeNow() || !apps) return null
    return (
        <CornerCard onOpen={openFromNudge} onDismiss={snoozeNudge} dismissLabel={t('dismiss')} className={className}>
            <span className="flex items-center gap-3 p-3 pe-10">
                <MobileAppQr url={apps.qrUrl} label={tApp('qrLabel')} className="w-16 rounded-lg" />
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-balance text-foreground">{t('cornerTitle')}</span>
                    <span className="block text-xs text-muted-foreground">{t('scanShort')}</span>
                </span>
            </span>
        </CornerCard>
    )
}
