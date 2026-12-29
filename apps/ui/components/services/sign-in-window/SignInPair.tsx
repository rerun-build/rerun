'use client'

import { Appear } from '@rerun/ui/motion'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import { Icon } from '@/components/ui/icon'
import { LinkedPair } from '@/components/ui/linked-pair'
import { serviceIconProps } from '@/lib/services/icons'
import { cn } from '@/lib/utils'

import { SignInBadge } from './SignInBadge'
import type { SignInWindowProps } from './types'

// The brand linked to the app being connected. The signal runs between them while the sign-in is
// open, then stops, and the app's corner says how it went.
export function SignInPair({ service, outcome, className }: Pick<SignInWindowProps, 'service' | 'outcome'> & { className?: string }) {
    const brand = useBrand()
    const settled = outcome.state !== 'waiting'
    return (
        <div className={cn('relative flex w-fit', className)}>
            <LinkedPair
                label={service ? `${brand.name}, ${service.name}` : brand.name}
                still={settled}
                left={
                    <Appear preset="pop" className="flex">
                        <BrandLogo size="xl" className="shadow-lg ring-1 ring-black/5" />
                    </Appear>
                }
                right={
                    <Appear preset="pop" delay={0.06} className="light relative flex">
                        <Icon size="xl" className="rounded-2xl bg-white shadow-lg ring-1 ring-black/5" {...serviceIconProps(service?.icon ?? null, service?.category)} />
                        {settled && <SignInBadge connected={outcome.state === 'connected'} />}
                    </Appear>
                }
            />
        </div>
    )
}
