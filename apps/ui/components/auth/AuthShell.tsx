'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { brandTerms } from '@/lib/brand/links'
import { cn } from '@/lib/utils'
import { BrandLogo } from '@/components/brand/BrandLogo'
import type { ElementType, ReactNode } from 'react'
import { AuthScene } from './AuthScene'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { useTranslations } from 'next-intl'

// The frame shared by every account entry: the iso scene fills the whole background, the form
// floats in the center without a card, the header (logo, title, subtitle) is centered above it, and
// the legal mentions close the bottom.
//
// `titleAs` exists for the dialog: Radix requires the title to be its own DialogTitle, whereas the
// /auth page wants an h1. The style is written once, here.
//
// `variant` tells the two frames apart. Both are painted in `--background`: the dialog replays the
// page as is, scenery included, and a lighter `--popover` would give the card away there. Only the
// mentions differ, the page having to stay above the consent bar when the dialog already handles it
// itself (`bottom-[var(--consent-inset)]` as a bottom sheet).
// `corner` sits in a row of its own above the centered block, on the scene, like the onboarding
// dialog's.
export function AuthShell({
    title,
    subtitle,
    titleAs: Title = 'h1',
    variant = 'page',
    corner,
    children,
}: {
    title: ReactNode
    subtitle: ReactNode
    titleAs?: ElementType
    variant?: 'page' | 'dialog'
    corner?: ReactNode
    children: ReactNode
}) {
    const isDialog = variant === 'dialog'

    return (
        <div className="relative isolate flex h-full min-h-0 w-full flex-col overflow-hidden bg-background text-foreground selection:bg-primary/20">
            <AuthScene variant={variant} />
            {corner && <div className="relative z-10 flex min-w-0 shrink-0 px-4 pt-4">{corner}</div>}

            <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-6 py-6 sm:py-10">
                <div className="mx-auto w-full max-w-sm space-y-6">
                    <div className="flex flex-col items-center space-y-4 text-center">
                        <BrandLogo size="md" wordmark />
                        <div className="space-y-2">
                            <Title className="text-3xl font-medium tracking-tight text-balance sm:text-4xl">{title}</Title>
                            <p className="text-base text-muted-foreground text-balance">{subtitle}</p>
                        </div>
                    </div>
                    {children}
                </div>
            </div>

            <p
                className={cn(
                    'relative z-10 shrink-0 px-6 text-center text-xs text-muted-foreground',
                    isDialog ? 'pb-[max(1.5rem,env(safe-area-inset-bottom))]' : 'pb-[calc(var(--consent-inset)+max(1.5rem,env(safe-area-inset-bottom)))]'
                )}
            >
                <AuthTerms />
            </p>
        </div>
    )
}

export function AuthTerms() {
    const t = useTranslations('auth')
    const links = brandTerms(useBrand())
    // A self-hosted install has its own terms, if any: Rerun's do not bind its users.
    if (!RERUN_CLOUD || !links) return null
    return t.rich('terms', {
        terms: chunks => (
            <a href={links.terms} target="_blank" rel="noreferrer" className="underline underline-offset-4 transition-colors hover:text-foreground">
                {chunks}
            </a>
        ),
        privacy: chunks => (
            <a href={links.privacy} target="_blank" rel="noreferrer" className="underline underline-offset-4 transition-colors hover:text-foreground">
                {chunks}
            </a>
        ),
    })
}
