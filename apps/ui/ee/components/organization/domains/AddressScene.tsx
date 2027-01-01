'use client'

import type { Brand } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { PanelStage } from '@/components/onboarding/panels/PanelStage'
import { brandSideStyle } from '@/lib/brand/css'
import { LockIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { usePageTheme } from '../preview-page'
import { Browser } from '../Browser'
import { PreviewFrame } from '../PreviewFrame'

const SCENE = { width: 1100, height: 760 }

type AddressSceneProps = { brand: Brand; address: string; status: 'live' | 'fix' }

// The sign-in page its clients open, at its address.
export function AddressScene({ brand, address, status }: AddressSceneProps) {
    const t = useTranslations('organization.domains.status')
    const theme = usePageTheme() ?? 'light'
    const bar = (
        <div className="relative flex h-10 shrink-0 items-center justify-center gap-2 border-b border-border px-28 text-base text-muted-foreground">
            <LockIcon className="size-4 shrink-0" />
            <AnimatePresence mode="wait" initial={false}>
                <motion.span key={address} {...MOTION.fade} className="truncate">
                    {address}
                </motion.span>
            </AnimatePresence>
            <AnimatePresence mode="wait" initial={false}>
                <motion.span key={status} {...MOTION.pop} className={cn('absolute end-2 inline-flex h-7 items-center rounded-full px-3 text-sm font-medium whitespace-nowrap', status === 'live' ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive')}>
                    {t(status)}
                </motion.span>
            </AnimatePresence>
        </div>
    )
    return (
        <div className="h-full min-h-0 flex-1">
            <PanelStage width={SCENE.width} height={SCENE.height} float={false}>
                <BrandProvider brand={brand}>
                    <div className={cn(theme, 'size-full rounded-xl bg-background text-foreground')} style={brandSideStyle(brand.color, theme)}>
                        <Browser address={address} bar={bar} className="h-full shadow-2xl shadow-black/20">
                            <PreviewFrame surface="auth" theme={theme} brand={brand} width={SCENE.width} className="min-h-0 flex-1" />
                        </Browser>
                    </div>
                </BrandProvider>
            </PanelStage>
        </div>
    )
}
