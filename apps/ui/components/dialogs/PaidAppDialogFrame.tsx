'use client'

import type { ReactNode } from 'react'
import { AccountsScreen, AccountsSkeleton, AppIcon, IntroScreen, type AppPresentation } from '@/components/apps/PaidAppViews'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PanelSteps } from '@/components/ui/panel-steps'
import type { AppConnectionView, AppSlug, AppsOverview } from '@/lib/apps/types'
import { cn } from '@/lib/utils'

// Over a paid app's hero, the dialog's close button sits inside the card, white on a dark chip that
// still reads if the card scrolls away from under it.
const CLOSE_OVER_HERO =
    '[&:has([data-paid-app-hero])_[data-slot=dialog-close]]:top-5 [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:end-5 [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:rounded-full [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:bg-black/25 [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:text-white [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:hover:bg-black/40 [&:has([data-paid-app-hero])_[data-slot=dialog-close]]:hover:text-white'

export type PaidAppHeader = { title: ReactNode; description?: ReactNode; onBack?: () => void; backLabel?: string }

type PaidAppDialogFrameProps = {
    slug: AppSlug
    // "Slack Pro": the title of the accounts page, and of the dialog for a screen reader when a page
    // is shown whole, without the header.
    name: string
    hiddenDescription: string
    open: boolean
    onOpenChange: (open: boolean) => void
    header: PaidAppHeader | null
    stepKey: string
    depth: number
    children: ReactNode
}

// The frame every paid app's dialog shares: its header pages, and the steps sliding under it.
export function PaidAppDialogFrame({ slug, name, hiddenDescription, open, onOpenChange, header, stepKey, depth, children }: PaidAppDialogFrameProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <PanelDialogContent className={cn('sm:h-[min(42rem,88dvh)] sm:max-w-xl', CLOSE_OVER_HERO)}>
                {header ? (
                    <DialogHeaderBar icon={<AppIcon slug={slug} size="md" />} {...header} page={{ key: stepKey, depth }} />
                ) : (
                    <DialogHeader className="sr-only">
                        <DialogTitle>{name}</DialogTitle>
                        <DialogDescription>{hiddenDescription}</DialogDescription>
                    </DialogHeader>
                )}

                <div className="flex min-h-0 flex-1 flex-col">
                    <PanelSteps stepKey={stepKey} depth={depth}>
                        {children}
                    </PanelSteps>
                </div>
            </PanelDialogContent>
        </Dialog>
    )
}

// The first page has no account yet: the app is introduced whole, without the header. `requested`:
// opened to add an account, the app is introduced even with accounts connected.
export function isPaidAppIntro(overview: AppsOverview | null, requested = false): boolean {
    return overview !== null && (requested || overview.connections.length === 0)
}

type PaidAppAccountsStepProps = {
    presentation: AppPresentation
    overview: AppsOverview | null
    intro: boolean
    pending: string | null
    error: string | null
    // Above the list of accounts, never over the intro.
    notice?: ReactNode
    onConnectStart: () => void
    onReconnect: (connection: AppConnectionView) => void
    onDisconnect: (connection: AppConnectionView) => void
    onAddSlot: () => void
    onRemoveSlot: () => void
    onRouting?: (connection: AppConnectionView) => void
}

export function PaidAppAccountsStep({ presentation, overview, intro, pending, error, notice, onConnectStart, onReconnect, onDisconnect, onAddSlot, onRemoveSlot, onRouting }: PaidAppAccountsStepProps) {
    return (
        <>
            {error && <p className="px-4 pt-3 text-[11px] text-destructive">{error}</p>}
            {!overview ? (
                <AccountsSkeleton />
            ) : isPaidAppIntro(overview, intro) ? (
                <IntroScreen presentation={presentation} overview={overview} pending={pending} onConnectStart={onConnectStart} onAddSlot={onAddSlot} onRemoveSlot={onRemoveSlot} />
            ) : (
                <>
                    {notice}
                    <AccountsScreen overview={overview} pending={pending} onConnectStart={onConnectStart} onReconnect={onReconnect} onDisconnect={onDisconnect} onAddSlot={onAddSlot} onRemoveSlot={onRemoveSlot} onRouting={onRouting} />
                </>
            )}
        </>
    )
}
