'use client'

import type { Brand } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { useElementSize } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useRef } from 'react'

import { cn } from '@/lib/utils'

import { usePageTheme } from '../preview-page'
import { Browser } from '../Browser'
import { PreviewFrame } from '../PreviewFrame'
import { SquareLogo } from '../SquareLogo'

const DESKTOP_WIDTH = 1180

export function BrandAppIcon({ brand, className }: { brand: Brand; className?: string }) {
    return <SquareLogo name={brand.name} iconUrl={brand.iconUrl} className={cn('rounded-[22.5%] shadow-sm ring-1 ring-black/5', className)} />
}

// Their desktop app: the product itself wearing their brand, in a window of its own.
function DesktopWindow({ brand, className }: { brand: Brand; className?: string }) {
    const theme = usePageTheme()
    const bar = (
        <div className="relative flex h-8 shrink-0 items-center gap-1.5 border-b border-border px-3">
            {['bg-[#ff5f57]', 'bg-[#febc2e]', 'bg-[#28c840]'].map(color => (
                <span key={color} aria-hidden className={cn('size-2.5 rounded-full', color)} />
            ))}
            <span className="absolute inset-x-16 flex items-center justify-center gap-1.5 truncate text-[11px] font-medium text-muted-foreground">
                <BrandAppIcon brand={brand} className="size-3.5 rounded-[4px] shadow-none" />
                {brand.name}
            </span>
        </div>
    )
    return (
        <Browser address="" bar={bar} className={className}>
            {theme ? <PreviewFrame surface="app" theme={theme} brand={brand} width={DESKTOP_WIDTH} className="aspect-[16/10] w-full" /> : <div className="aspect-[16/10] w-full bg-background" />}
        </Browser>
    )
}

const APPLE_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif'

// Each Home Screen, its free slot and the label under it, in percents of its picture.
const HOME_SCREENS = {
    iphone: {
        src: '/white-label/iphone.webp',
        aspect: 'aspect-[675/1380]',
        slot: { left: '73.9%', top: '33.4%', width: '14.2%' },
        label: { left: '70.1%', top: '40.8%', width: '21.9%' },
        text: 'text-[2.7cqw]',
    },
    ipad: {
        src: '/white-label/ipad.webp',
        aspect: 'aspect-[1300/943]',
        slot: { left: '78.05%', top: '65.17%', width: '5.02%' },
        label: { left: '76%', top: '72.75%', width: '9%' },
        text: 'text-[0.8cqw]',
    },
} as const

function Picture({ src }: { src: string }) {
    return <img src={src} alt="" draggable={false} decoding="async" className="pointer-events-none absolute inset-0 size-full" />
}

// Their app on the Home Screen of a phone or a tablet, its name under it.
export function HomeScreen({ device, brand }: { device: keyof typeof HOME_SCREENS; brand: Brand }) {
    const { src, aspect, slot, label, text } = HOME_SCREENS[device]
    return (
        <div aria-hidden className={cn('@container relative select-none', aspect)}>
            <Picture src={src} />
            <motion.span {...MOTION.pop} className="absolute grid aspect-square" style={slot}>
                <BrandAppIcon brand={brand} className="size-full shadow-none ring-0" />
            </motion.span>
            <span className={cn('absolute truncate text-center leading-none font-medium text-white', text)} style={{ ...label, fontFamily: APPLE_FONT, textShadow: '0 0.5px 1.5px rgb(0 0 0 / 0.3)' }}>
                {brand.name}
            </span>
        </div>
    )
}

const MAC_MENUS = { left: '12.8%', top: '3.63%' }
const MAC_MENU_NAMES = ['File', 'Edit', 'View', 'Window', 'Help']
const MAC_WINDOW = { left: '23.4%', top: '12.9%', width: '52.7%', height: '57.9%' }
// The window is laid out at this width, then scaled to its place, so it keeps its proportions.
const MAC_WINDOW_WIDTH = 620

// A client's Mac: their app in front, its name in the menu bar and its window over the desktop.
export function MacDesktop({ brand }: { brand: Brand }) {
    const place = useRef<HTMLDivElement>(null)
    const { width } = useElementSize(place)
    return (
        <div aria-hidden className="@container relative aspect-[1600/965] select-none">
            <Picture src="/white-label/mac.webp" />
            <span className="absolute flex -translate-y-1/2 gap-[1.15cqw] text-[0.82cqw] leading-none text-white" style={{ ...MAC_MENUS, fontFamily: APPLE_FONT }}>
                <span className="font-bold">{brand.name}</span>
                {MAC_MENU_NAMES.map(menu => (
                    <span key={menu}>{menu}</span>
                ))}
            </span>
            <div ref={place} className="absolute" style={MAC_WINDOW}>
                {width > 0 && (
                    <motion.div {...MOTION.rise} className="absolute inset-0 overflow-hidden rounded-[0.6cqw]">
                        <div className="origin-top-left" style={{ width: MAC_WINDOW_WIDTH, transform: `scale(${width / MAC_WINDOW_WIDTH})` }}>
                            <DesktopWindow brand={brand} className="rounded-lg shadow-none [&_iframe]:pointer-events-none" />
                        </div>
                    </motion.div>
                )}
            </div>
        </div>
    )
}
