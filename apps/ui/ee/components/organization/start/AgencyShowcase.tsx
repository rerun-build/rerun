'use client'

import { MICROS_PER_CREDIT, TRIAL_DAYS, whiteLabelWorkspaceCents, type CoworkerLook } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { AndroidLogo, AppleLogo, WindowsLogo } from '@/components/brand/PlatformLogo'
import { CAST } from '@/components/onboarding/panels/cast'
import { ForemanAccent } from '@/components/onboarding/panels/ForemanAccent'
import { PanelStage } from '@/components/onboarding/panels/PanelStage'
import { ShowcaseChapters } from '@/components/onboarding/showcase/Showcase'
import { LaptopFrame, PhoneFrame } from '@/components/ui/device-frames'
import type { AgencyOffer } from '@/ee/lib/organizations/agency-offer'
import { usePriceText } from '@/hooks/usePriceText'
import { brandSideStyle } from '@/lib/brand/css'
import { GlobeIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { Browser } from '../Browser'
import { AppPreview } from '../preview/AppPreview'
import { AuthPreview } from '../preview/AuthPreview'
import type { ConsoleWorkspace } from '../types'
import { WorkspacesView } from '../workspaces/WorkspacesView'
import { AgencyPlan } from './AgencyPlan'
import { HOUSE_BRAND, SHOWCASE_BRANDS, type ShowcaseBrand } from './showcase-brands'

const BRAND_HOLD_MS = 2400
const noop = () => {}
const NO_ACTIONS = { onOpen: noop, onResend: noop, onCopyLink: noop, onAddCredits: noop, onArchive: noop, onRestore: noop }
const MINUTE_MS = 60_000

function useCyclingBrand(): { shown: ShowcaseBrand; index: number } {
    const still = usePrefersReducedMotion()
    const [index, setIndex] = useState(0)
    useEffect(() => {
        if (still || SHOWCASE_BRANDS.length < 2) return
        const timer = setInterval(() => setIndex(current => (current + 1) % SHOWCASE_BRANDS.length), BRAND_HOLD_MS)
        return () => clearInterval(timer)
    }, [still])
    return { shown: SHOWCASE_BRANDS[index]!, index }
}

// The agency's app, worn in its own colours on this picture only.
function BrandedApp({ shown }: { shown: ShowcaseBrand }) {
    return (
        <div className="dark size-full bg-background text-foreground [&>main]:h-full!" style={brandSideStyle(shown.brand.color, 'dark')}>
            <AppPreview brand={shown.brand} coworkerImageUrls={[]} />
        </div>
    )
}

// The brands on show, as their logos floating over the corner of the window.
function BrandPicker({ current }: { current: number }) {
    return (
        <div aria-hidden className="absolute -top-6 -end-6 z-20 flex animate-panel-float items-center gap-2 rounded-2xl bg-popover p-2 shadow-2xl shadow-black/40 ring-1 ring-foreground/10 motion-reduce:animate-none">
            {SHOWCASE_BRANDS.map(({ id, brand }, index) => (
                <img key={id} src={brand.iconUrl ?? undefined} alt="" className={cn('size-9 rounded-[0.6rem] object-cover transition-all duration-300', index === current ? 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-popover' : 'opacity-50 grayscale')} />
            ))}
        </div>
    )
}

// The same app under one brand after another: name, logo, colour and address.
function BrandSlide() {
    const { shown, index } = useCyclingBrand()
    return (
        <PanelStage width={840} height={560} maxScale={0.78} accent={<ForemanAccent facing="right" className="left-10" />} controls={<BrandPicker current={index} />}>
            <Browser address={shown.address} className="h-full shadow-2xl shadow-black/30">
                <div className="min-h-0 flex-1">
                    <BrandedApp shown={shown} />
                </div>
            </Browser>
        </PanelStage>
    )
}

type Platform = { id: 'mac' | 'windows' | 'web' | 'iphone' | 'android'; Logo: ComponentType<{ className?: string }> }

const PLATFORMS: Platform[] = [
    { id: 'mac', Logo: AppleLogo },
    { id: 'windows', Logo: WindowsLogo },
    { id: 'web', Logo: GlobeIcon },
    { id: 'iphone', Logo: AppleLogo },
    { id: 'android', Logo: AndroidLogo },
]

// The same brand on a laptop and on a phone, and every system the app ships on.
function DevicesSlide() {
    const t = useTranslations('auth.page.agency.showcase.devices.platforms')
    return (
        <PanelStage width={920} height={660} maxScale={0.74} accent={<ForemanAccent facing="right" delay={0.6} className="left-32" />}>
            <div className="relative size-full">
                <div className="absolute start-14 top-0">
                    <LaptopFrame>
                        <BrandedApp shown={HOUSE_BRAND} />
                    </LaptopFrame>
                </div>
                <div className="absolute end-0 top-28 animate-panel-float motion-reduce:animate-none" style={{ animationDelay: '-2.5s' } as CSSProperties}>
                    <PhoneFrame>
                        <BrandProvider brand={HOUSE_BRAND.brand}>
                            <div className="dark size-full pt-10" style={brandSideStyle(HOUSE_BRAND.brand.color, 'dark')}>
                                <AuthPreview brand={HOUSE_BRAND.brand} />
                            </div>
                        </BrandProvider>
                    </PhoneFrame>
                </div>
                <ul className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-3">
                    {PLATFORMS.map(({ id, Logo }, index) => (
                        <motion.li
                            key={id}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.3 + index * 0.08, type: 'spring', stiffness: 260, damping: 24 }}
                            className="flex items-center gap-2.5 rounded-full bg-popover px-5 py-3 text-lg font-medium text-popover-foreground shadow-xl shadow-black/30 ring-1 ring-foreground/10"
                        >
                            <Logo className="size-6" />
                            {t(id)}
                        </motion.li>
                    ))}
                </ul>
            </div>
        </PanelStage>
    )
}

function clientWorkspace(shown: ShowcaseBrand, index: number, cast: number[], now: number): ConsoleWorkspace {
    return {
        id: index + 1,
        name: shown.brand.name,
        iconUrl: shown.brand.iconUrl,
        status: 'active',
        memberCount: 3,
        coworkerCount: cast.length,
        coworkers: cast.map((member, position) => ({ id: `${CAST[member]!.id}-${index}`, name: CAST[member]!.name, look: CAST[member]!.look as CoworkerLook, status: position === 0 ? 'working' : 'idle' })),
        pendingAdmin: null,
        creditMicros: 600 * MICROS_PER_CREDIT,
        creditGiven: true,
        spentPerDayMicros: 6 * MICROS_PER_CREDIT,
        machine: 'running',
        diskPercent: 22,
        lastActivityAt: new Date(now - (index + 1) * 7 * MINUTE_MS).toISOString(),
    }
}

const CASTS = [
    [0, 1, 2, 4],
    [3, 4],
    [1, 2],
    [2, 0, 3],
]

// The agency's console at its own address: the board of its client workspaces, run by a teammate
// whose cursor adds a client, then goes from one board to the next.
const CONSOLE = { width: 900, height: 700, scale: 0.8 }
const CURSOR_STEP_MS = 1700
const TEAMMATE = 'Maya'

type CursorStep = { target: 'new' | number; click?: boolean }

const CURSOR_SCRIPT: CursorStep[] = [{ target: 'new', click: true }, { target: 3 }, { target: 0, click: true }, { target: 1 }, { target: 2, click: true }]

function TeammateCursor({ x, y, clicking, color }: { x: number; y: number; clicking: boolean; color: string }) {
    return (
        <motion.div aria-hidden className="pointer-events-none absolute top-0 left-0 z-30" initial={false} animate={{ x, y }} transition={{ type: 'spring', stiffness: 90, damping: 18, mass: 0.9 }}>
            <motion.svg viewBox="0 0 24 24" className="size-10 drop-shadow-[0_4px_8px_rgb(0_0_0/0.5)]" animate={{ scale: clicking ? 0.82 : 1 }} transition={{ duration: 0.15 }}>
                <path d="M4 2.5 20 11l-7.2 1.9L9.6 20z" fill="#fff" stroke="#111" strokeWidth="1.4" strokeLinejoin="round" />
            </motion.svg>
            {clicking && <motion.span className="absolute top-0 left-0 size-10 rounded-full" style={{ backgroundColor: color }} initial={{ opacity: 0.55, scale: 0.3 }} animate={{ opacity: 0, scale: 2.2 }} transition={{ duration: 0.5 }} />}
            <span className="absolute top-8 left-7 rounded-full px-3 py-1 text-base font-medium whitespace-nowrap text-black shadow-lg" style={{ backgroundColor: color }}>
                {TEAMMATE}
            </span>
        </motion.div>
    )
}

function ConsoleSlide() {
    const still = usePrefersReducedMotion()
    const [all] = useState(() => SHOWCASE_BRANDS.slice(0, CASTS.length).map((shown, index) => clientWorkspace(shown, index, CASTS[index]!, Date.now())))
    const [count, setCount] = useState(Math.max(all.length - 1, 1))
    const [step, setStep] = useState(-1)
    const [clicking, setClicking] = useState(false)
    const [cursor, setCursor] = useState({ x: CONSOLE.width - 120, y: CONSOLE.height - 80 })
    const frame = useRef<HTMLDivElement>(null)
    const workspaces = useMemo(() => all.slice(0, count), [all, count])

    useEffect(() => {
        if (still) return
        const timer = setInterval(() => setStep(current => current + 1), CURSOR_STEP_MS)
        return () => clearInterval(timer)
    }, [still])

    useEffect(() => {
        if (step < 0) return
        const scripted = CURSOR_SCRIPT[step % CURSOR_SCRIPT.length]!
        const root = frame.current
        if (!root) return
        const bounds = root.getBoundingClientRect()
        const scale = bounds.width / CONSOLE.width
        const target = scripted.target === 'new' ? root.querySelector('[data-console-target="new"]') : root.querySelectorAll('[data-console-target="workspace"]')[scripted.target]
        if (!target) return
        const box = target.getBoundingClientRect()
        const at = { x: (box.left - bounds.left + box.width * (scripted.target === 'new' ? 0.5 : 0.62)) / scale, y: (box.top - bounds.top + box.height * (scripted.target === 'new' ? 0.55 : 0.4)) / scale }
        setCursor(at)
        if (!scripted.click) return
        const press = setTimeout(() => {
            setClicking(true)
            if (scripted.target === 'new') setCount(current => (current < all.length ? current + 1 : Math.max(all.length - 1, 1)))
        }, CURSOR_STEP_MS * 0.55)
        const release = setTimeout(() => setClicking(false), CURSOR_STEP_MS * 0.55 + 260)
        return () => {
            clearTimeout(press)
            clearTimeout(release)
        }
    }, [step, all.length])

    const color = HOUSE_BRAND.brand.color ?? '#ffffff'
    return (
        <PanelStage width={CONSOLE.width * CONSOLE.scale} height={CONSOLE.height * CONSOLE.scale + 36} maxScale={1} accent={<ForemanAccent facing="left" delay={0.3} className="right-12" />}>
            <Browser address={HOUSE_BRAND.address} className="h-full shadow-2xl shadow-black/30">
                <div ref={frame} className="relative overflow-hidden" style={{ width: CONSOLE.width * CONSOLE.scale, height: CONSOLE.height * CONSOLE.scale }}>
                    <div className="dark origin-top-left rtl:origin-top-right bg-background text-foreground" style={{ ...brandSideStyle(HOUSE_BRAND.brand.color, 'dark'), width: CONSOLE.width, height: CONSOLE.height, transform: `scale(${CONSOLE.scale})` }}>
                        <WorkspacesView workspaces={workspaces} maxWorkspaces={10} block={null} pending={null} actions={NO_ACTIONS} />
                    </div>
                    <div className="absolute inset-0 origin-top-left rtl:origin-top-right" style={{ width: CONSOLE.width, height: CONSOLE.height, transform: `scale(${CONSOLE.scale})` }}>
                        <TeammateCursor x={cursor.x} y={cursor.y} clicking={clicking} color={color} />
                    </div>
                </div>
            </Browser>
        </PanelStage>
    )
}

// What the agency pays, under its own name.
function trialSlide(offer: AgencyOffer): ComponentType {
    return function TrialSlide() {
        return (
            <PanelStage width={448} height={600} maxScale={0.82} accent={<ForemanAccent facing="left" delay={0.4} className="right-8" />}>
                <AgencyPlan workspaces={offer.workspaces} brand={{ name: HOUSE_BRAND.brand.name, address: HOUSE_BRAND.address }} trial={offer.trial} />
            </PanelStage>
        )
    }
}

// The panel beside the sign-in an agency meets on its way to the white label, then beside its sign-up: what
// its clients will see, in three chapters. The sign-in adds what it pays; the sign-up asks for no card and
// says no price.
export function AgencyShowcase({ offer }: { offer: AgencyOffer | null }) {
    const { currency } = useCurrency()
    const money = usePriceText()
    const t = useTranslations('auth.page.agency.showcase')
    const plan = useMemo(() => (offer ? { offer, Slide: trialSlide(offer) } : null), [offer])
    const price = offer ? money(whiteLabelWorkspaceCents(offer.workspaces, currency)) : ''
    return (
        <ShowcaseChapters
            chapters={[
                { id: 'brand', Slide: BrandSlide, tab: t('brand.tab'), title: t('brand.title'), line: t('brand.line') },
                { id: 'devices', Slide: DevicesSlide, tab: t('devices.tab'), title: t('devices.title'), line: t('devices.line') },
                { id: 'clients', Slide: ConsoleSlide, tab: t('clients.tab'), title: t('clients.title'), line: t('clients.line') },
                ...(plan
                    ? [
                          {
                              id: 'trial',
                              Slide: plan.Slide,
                              tab: t('trial.tab'),
                              title: plan.offer.trial ? t('trial.title', { days: TRIAL_DAYS }) : t('trial.paidTitle'),
                              line: plan.offer.trial ? t('trial.line', { price, zero: money(0) }) : t('trial.paidLine', { price }),
                          },
                      ]
                    : []),
            ]}
        />
    )
}
