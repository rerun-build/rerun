'use client'

import type { Brand } from '@rerun/contracts'
import type { ReactNode } from 'react'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { PanelStage } from '@/components/onboarding/panels/PanelStage'
import { PhoneFrame } from '@/components/ui/device-frames'
import type { PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { brandSideStyle } from '@/lib/brand/css'
import { cn } from '@/lib/utils'

import { addressOf } from '../preview-page'
import { Browser } from '../Browser'
import { PreviewFrame } from '../PreviewFrame'
import { PhonePreview } from '../preview/PhonePreview'

const STAGE = { width: 1320, height: 860 }
const BROWSER = { width: 1100, height: 720 }
const PHONE = { width: 232, height: 480, transform: 'scale(1.45)' }

type BrandSceneProps = { brand: Brand; theme: PreviewTheme; coworkerImageUrls: string[]; className?: string }

// The first two screens of its clients at once: the sign-in page, where the logo and the name are largest, and the
// phone app over its corner.
export function BrandScene({ brand, theme, coworkerImageUrls, className }: BrandSceneProps) {
    const themed = (screen: ReactNode, rounded?: string) => (
        <BrandProvider brand={brand}>
            <div className={cn(theme, 'size-full bg-background text-foreground [&_main]:h-full!', rounded)} style={brandSideStyle(brand.color, theme)}>
                {screen}
            </div>
        </BrandProvider>
    )
    return (
        <div className={cn('h-full', className)}>
            <PanelStage {...STAGE} float={false}>
                <div className="relative size-full">
                    <div className="absolute start-0 top-0" style={BROWSER}>
                        {themed(
                            <Browser address={addressOf(brand)} className="h-full shadow-2xl shadow-black/30">
                                <PreviewFrame surface="auth" theme={theme} brand={brand} width={BROWSER.width} className="min-h-0 flex-1" />
                            </Browser>,
                            'rounded-xl',
                        )}
                    </div>
                    <div className="absolute end-0 bottom-0 origin-bottom-right rtl:origin-bottom-left" style={PHONE}>
                        <PhoneFrame>{themed(<PhonePreview brand={brand} coworkerImageUrls={coworkerImageUrls} />)}</PhoneFrame>
                    </div>
                </div>
            </PanelStage>
        </div>
    )
}
