'use client'

import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import { useOfferedPlanName, type OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LinkedPair } from '@/components/ui/linked-pair'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { Monitor } from '@/lib/icons'

import { FoundPlansGround } from './FoundPlansGround'

const SPRING = { type: 'spring', stiffness: 260, damping: 22 } as const

// The AI plans the desktop app found signed in on this computer and that the workspace does not run on
// yet. Connecting one starts that provider's own sign-in: no token ever leaves the computer.
type FoundPlansPairDialogProps = {
    open: boolean
    plans: OfferedPlan[]
    onConnect: (plan: OfferedPlan) => void
    onLater: () => void
}

// The provider's mark linked to the brand's over a band in the provider's colours, one
// question, one button. Several plans found stack their marks on a grey band, one row each.
export function FoundPlansPairDialog({ open, plans, onConnect, onLater }: FoundPlansPairDialogProps) {
    const t = useTranslations('connections.foundPlans')
    const planName = useOfferedPlanName()
    const brand = useBrand()
    const single = plans.length === 1 ? plans[0] : null

    return (
        <Dialog open={open} onOpenChange={next => !next && onLater()}>
            <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-sm">
                <FoundPlansHero plans={plans} />
                <div className="relative flex flex-col items-center gap-5 px-6 pt-5 pb-6 text-center">
                    <DialogHeader className="items-center gap-1.5 text-center">
                        <DialogTitle className="text-xl text-balance">{single ? t('pair.title', { plan: planName(single), brand: brand.name }) : t('pair.titleMany', { brand: brand.name })}</DialogTitle>
                        <DialogDescription className="flex items-center gap-1.5">
                            <Monitor className="size-3.5" />
                            {t('onComputer')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex w-full flex-col gap-2">
                        {single ? (
                            <Button size="lg" onClick={() => onConnect(single)}>
                                {t('connect')}
                            </Button>
                        ) : (
                            plans.map(plan => (
                                <Button key={plan} size="lg" variant="outline" className="justify-start" onClick={() => onConnect(plan)}>
                                    <ProviderIcon provider={plan} className="size-4" />
                                    <span className="truncate">{planName(plan)}</span>
                                    <span className="ms-auto text-xs text-muted-foreground">{t('connect')}</span>
                                </Button>
                            ))
                        )}
                        <Button variant="ghost" onClick={onLater}>
                            {t('later')}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    )
}

// The band and the two marks sliding towards each other, then the dots that link them. The dots
// light in white over the band. The band melts into the dialog rather than stopping on a line.
function FoundPlansHero({ plans }: { plans: OfferedPlan[] }) {
    const t = useTranslations('connections.foundPlans')
    const brand = useBrand()
    const still = usePrefersReducedMotion()
    const from = (x: number) => (still ? { opacity: 0 } : { opacity: 0, x, scale: 0.8 })
    const to = { opacity: 1, x: 0, scale: 1 }

    return (
        <div className="relative flex h-40 items-center justify-center">
            <FoundPlansGround plans={plans} />
            <LinkedPair
                label={t('pair.linked', { brand: brand.name })}
                className="relative [--foreground:#fff] [--muted-foreground:#fff]"
                left={
                    <motion.span initial={from(-28)} animate={to} transition={SPRING} className="flex -space-x-5">
                        {plans.map((plan, index) => (
                            <span key={plan} className="flex size-16 items-center justify-center rounded-2xl bg-white text-neutral-950 shadow-xl ring-1 ring-black/5" style={{ zIndex: plans.length - index }}>
                                <ProviderIcon provider={plan} className="size-8" />
                            </span>
                        ))}
                    </motion.span>
                }
                right={
                    <motion.span initial={from(28)} animate={to} transition={{ ...SPRING, delay: 0.08 }} className="flex">
                        <BrandLogo size="xl" className="shadow-xl ring-1 ring-black/5" />
                    </motion.span>
                }
            />
        </div>
    )
}
