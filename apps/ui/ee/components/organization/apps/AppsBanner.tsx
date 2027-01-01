'use client'

import { brandBandColors, type Brand } from '@rerun/contracts'
import { GLIDE, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

import { AppleLogo, AppStoreLogo, GooglePlayLogo, WindowsLogo } from '@/components/brand/PlatformLogo'
import { ShaderBand } from '@/components/ui/shader-band'
import { MonitorIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { HomeScreen, MacDesktop } from './AppsDevices'
import type { AppsPack } from './types'

type Store = { name: string; icon: ComponentType<{ className?: string }>; iconClassName?: string }

const STORES: Record<'mobile' | 'desktop', Store[]> = {
    mobile: [
        { name: 'App Store', icon: AppStoreLogo },
        { name: 'Google Play', icon: GooglePlayLogo },
    ],
    desktop: [
        { name: 'Mac', icon: AppleLogo },
        { name: 'Windows', icon: WindowsLogo, iconClassName: 'fill-white' },
        { name: 'Linux', icon: MonitorIcon },
    ],
}

// By the banner's own width, which the rail narrows, and by what the pack shows beside each device.
const WIDTHS = {
    mac: { alone: 'w-[20rem] @md:w-[26rem] @3xl:w-[32rem] @4xl:w-[40rem]', together: 'w-[15rem] @md:w-[18rem] @3xl:w-[26rem] @4xl:w-[32rem]' },
    iphone: { alone: '-ms-8 w-[6.5rem] @md:-ms-10 @md:w-[7.5rem] @3xl:-ms-12 @3xl:w-[8.5rem] @4xl:-ms-14 @4xl:w-[10rem]', together: '-ms-6 w-[5.5rem] @md:-ms-8 @md:w-[6.5rem] @3xl:-ms-10 @3xl:w-[7rem] @4xl:-ms-12 @4xl:w-[8.5rem]' },
    ipad: { alone: 'w-[13rem] @md:w-[17rem] @3xl:w-[22rem] @4xl:w-[27rem]', together: '-ms-8 w-[15rem] @4xl:w-[18rem]' },
} as const

const DEVICE = { ...MOTION.lift, transition: { ...MOTION.lift.transition, layout: GLIDE } }

// The agency's colour, the stores of the pack, and the devices its app is installed on. A device that stays from one pack
// to the next glides to its place; one that comes rises from the band.
export function AppsBanner({ pack, brand }: { pack: AppsPack; brand: Brand }) {
    const t = useTranslations('organization.apps.offer')
    const mobile = pack !== 'desktop'
    const desktop = pack !== 'mobile'
    const together = mobile && desktop
    const size = together ? 'together' : 'alone'
    const stores = [...(mobile ? STORES.mobile : []), ...(desktop ? STORES.desktop : [])]
    return (
        <div className="@container">
            <div className="relative isolate h-[22rem] overflow-hidden @3xl:h-[26rem] @4xl:h-[30rem]">
                <ShaderBand colors={brandBandColors(brand.color)} />
                <motion.ul layout transition={GLIDE} aria-label={t('stores')} className="absolute inset-x-0 top-5 z-30 flex flex-wrap justify-center gap-2 px-4">
                    <AnimatePresence mode="popLayout" initial={false}>
                        {stores.map(({ name, icon: StoreIcon, iconClassName }) => (
                            <motion.li key={name} layout {...MOTION.pop} className="flex items-center gap-2 rounded-full bg-white/15 py-1.5 ps-2.5 pe-3.5 text-sm font-medium text-white ring-1 ring-white/25 backdrop-blur-sm">
                                <StoreIcon className={cn('size-4', iconClassName)} />
                                {name}
                            </motion.li>
                        ))}
                    </AnimatePresence>
                </motion.ul>
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-center px-4 pb-5 @3xl:pb-7">
                    <AnimatePresence mode="popLayout" initial={false}>
                        {desktop && (
                            <motion.div key="mac" layout {...DEVICE} className={cn('shrink-0 drop-shadow-2xl', WIDTHS.mac[size])}>
                                <MacDesktop brand={brand} />
                            </motion.div>
                        )}
                        {mobile && !together && (
                            <motion.div key="ipad" layout {...DEVICE} className={cn('shrink-0 drop-shadow-2xl', WIDTHS.ipad.alone)}>
                                <HomeScreen device="ipad" brand={brand} />
                            </motion.div>
                        )}
                        {mobile && (
                            <motion.div key="iphone" layout {...DEVICE} className={cn('relative z-20 shrink-0 drop-shadow-2xl', WIDTHS.iphone[size])}>
                                <HomeScreen device="iphone" brand={brand} />
                            </motion.div>
                        )}
                        {together && (
                            <motion.div key="ipad-behind" layout {...DEVICE} className={cn('relative z-10 shrink-0 drop-shadow-2xl @max-3xl:hidden', WIDTHS.ipad.together)}>
                                <HomeScreen device="ipad" brand={brand} />
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>
        </div>
    )
}
