'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { useTranslations } from 'next-intl'
import { Appear } from '@rerun/ui/motion'
import { LinkedInIcon, SlackIcon, TelegramIcon, WhatsAppIcon, XIcon } from '@rerun/ui/experts'
import { StatusDot, useIsMobile } from '@rerun/ui/primitives'
import { MENU_ICON, MENU_ROW, offsetToMenuEdge } from '@/components/layout/workspace-menu/menu-surface'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenuIcon, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { appInfo } from '@/lib/apps/catalog'
import type { AppSlug } from '@/lib/apps/types'
import { ChevronRightIcon, PlusIcon, PuzzleIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { usePaidAppsStore, type AppAccounts } from '@/stores/paid-apps.store'

type Glyph = ComponentType<{ className?: string }>
// An app sold per call has no account to light its glyph with: it has no colour.
type AppLook = { glyph: Glyph; color?: string }

const PAID_APP_LOOKS: Record<AppSlug, AppLook> = {
    linkedin: { glyph: LinkedInIcon, color: '#0a66c2' },
    whatsapp: { glyph: WhatsAppIcon, color: '#25d366' },
    slack: { glyph: SlackIcon, color: '#4a154b' },
    telegram: { glyph: TelegramIcon, color: '#229ed9' },
}

// The apps sold per call on the Rerun credit that have a row of their own, by catalogue slug.
const CREDIT_SOLD_LOOKS: Record<string, AppLook> = { x: { glyph: XIcon } }

type MenuCreditSoldApp = { slug: string; name: string }

// The accounts of each paid app, read each time the menu opens and after a connection changes.
function useAppAccounts(): Partial<Record<AppSlug, AppAccounts>> {
    const revision = usePaidAppsStore(s => s.revision)
    const refreshConnected = usePaidAppsStore(s => s.refreshConnected)
    useEffect(() => {
        void refreshConnected()
    }, [revision, refreshConnected])
    return usePaidAppsStore(s => s.connected)
}

// An app without an account keeps its glyph on the menu's grey: its colour comes with its first account.
// `!` because a lit menu row forces its children to the accent colour.
function AppTile({ look, off, className }: { look: AppLook; off: boolean; className?: string }) {
    const Glyph = look.glyph
    return (
        <span className={cn('flex shrink-0 items-center justify-center', off ? 'bg-popover-hover text-muted-foreground!' : 'text-white!', className)} style={off ? undefined : { backgroundColor: look.color }}>
            <Glyph />
        </span>
    )
}

// One row of Add-ons: a paid app, counted in the accounts it runs and those signed out, or an app sold per
// call on the credit (X), which has no account and keeps its hint.
type AddOn = { key: string; name: string; look: AppLook; count: number | null; signedOut: number; hint: string; onSelect: () => void }

// Stacked, they fan out a little while the row is lit, as if the drawer opened.
function AppLogos({ addOns }: { addOns: AddOn[] }) {
    return (
        <span aria-hidden className="ms-auto flex">
            {addOns.map((addOn, index) => (
                <span key={addOn.key} className={cn('flex transition-[margin] ease-standard duration-(--motion-fast)', index > 0 && '-ms-1 group-focus/addons:ms-0.5 group-data-[state=open]/addons:ms-0.5')}>
                    <AppTile look={addOn.look} off={!addOn.count || !addOn.look.color} className="size-4.5 rounded-[5px] ring-2 ring-popover-raised [&_svg]:size-2.5!" />
                </span>
            ))}
        </span>
    )
}

// A paid app is bought per account, so every row offers "Add", whether or not some are running, unless
// an account was signed out: the row then says so and reconnects it. The whole row is the action: the
// button is its picture and lights up with it.
function AppRow({ addOn }: { addOn: AddOn }) {
    const t = useTranslations('apps.menu')
    const tAccounts = useTranslations('apps.accounts')
    return (
        <DropdownMenuItem onSelect={addOn.onSelect} className="w-full gap-2.5 rounded-lg p-1.5">
            <AppTile look={addOn.look} off={!addOn.count || !addOn.look.color} className="size-8 rounded-lg [&_svg]:size-4!" />
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{addOn.name}</span>
                {addOn.signedOut > 0 ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground!">
                        <StatusDot tone="destructive" />
                        {t('signedOut', { count: addOn.signedOut })}
                    </span>
                ) : addOn.count ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground!">
                        <StatusDot tone="success" />
                        {t('connected', { count: addOn.count })}
                    </span>
                ) : (
                    <span className="block truncate text-xs text-muted-foreground!">{addOn.hint}</span>
                )}
            </span>
            <span aria-hidden className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'pointer-events-none group-focus/dropdown-menu-item:bg-muted')}>
                {addOn.signedOut === 0 && <PlusIcon className="size-3" />}
                {addOn.signedOut > 0 ? tAccounts('reconnect') : t('add')}
            </span>
        </DropdownMenuItem>
    )
}

function AppRows({ addOns }: { addOns: AddOn[] }) {
    const t = useTranslations('apps.menu')
    return (
        <>
            <p className="px-1.5 pt-1 pb-1.5 text-xs text-muted-foreground">{t('heading')}</p>
            {addOns.map(addOn => (
                <AppRow key={addOn.key} addOn={addOn} />
            ))}
        </>
    )
}

type OpenPaidApp = (slug: AppSlug, reconnectId?: string) => void

function useAddOns(apps: AppSlug[], creditSold: MenuCreditSoldApp[], onOpen: OpenPaidApp, onOpenCreditSold?: (slug: string) => void): AddOn[] {
    const t = useTranslations('apps.menu')
    const accounts = useAppAccounts()
    return [
        ...apps.map(slug => {
            const signedOut = accounts[slug]?.signedOut ?? null
            return { key: slug, name: appInfo(slug).name, look: PAID_APP_LOOKS[slug], count: accounts[slug]?.running ?? 0, signedOut: signedOut?.count ?? 0, hint: t(`hint.${slug}`), onSelect: () => onOpen(slug, signedOut?.firstId) }
        }),
        ...creditSold
            .filter(app => CREDIT_SOLD_LOOKS[app.slug])
            .map(app => ({ key: app.slug, name: app.name, look: CREDIT_SOLD_LOOKS[app.slug], count: null, signedOut: 0, hint: t('hint.x'), onSelect: () => onOpenCreditSold?.(app.slug) })),
    ]
}

// The paid apps offered to the workspace, last of its tools, and the apps sold per call on the credit:
// one "Add-ons" row with their logos, which opens one row per app. On a phone the rows unfold under it.
export function AppsMenuSection({ apps, creditSold = [], onOpen, onOpenCreditSold }: { apps: AppSlug[]; creditSold?: MenuCreditSoldApp[]; onOpen: OpenPaidApp; onOpenCreditSold?: (slug: string) => void }) {
    const t = useTranslations('apps.menu')
    const isMobile = useIsMobile()
    const addOns = useAddOns(apps, creditSold, onOpen, onOpenCreditSold)
    const [unfolded, setUnfolded] = useState(false)
    const [panelOffset, setPanelOffset] = useState(0)

    if (addOns.length === 0) return null

    const label = (
        <>
            <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                <PuzzleIcon />
            </DropdownMenuIcon>
            {t('title')}
            <AppLogos addOns={addOns} />
        </>
    )

    if (isMobile)
        return (
            <>
                <DropdownMenuItem
                    aria-expanded={unfolded}
                    onSelect={event => {
                        event.preventDefault()
                        setUnfolded(value => !value)
                    }}
                    className={cn(MENU_ROW, 'group/addons', unfolded && 'bg-popover-hover')}
                >
                    {label}
                    <ChevronRightIcon className={cn('size-3.5! text-muted-foreground transition-transform ease-standard duration-(--motion-fast)', unfolded && 'rotate-90')} />
                </DropdownMenuItem>
                <Appear preset="collapse" show={unfolded} initial={false}>
                    <div className="flex flex-col pt-1">
                        <AppRows addOns={addOns} />
                    </div>
                </Appear>
            </>
        )

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger
                onPointerEnter={event => setPanelOffset(offsetToMenuEdge(event.currentTarget))}
                onFocus={event => setPanelOffset(offsetToMenuEdge(event.currentTarget))}
                className={cn(MENU_ROW, 'group/addons [&>svg:last-child]:ms-0 [&>svg:last-child]:size-3.5 [&>svg:last-child]:text-muted-foreground')}
            >
                {label}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent sideOffset={panelOffset} className="w-72">
                <AppRows addOns={addOns} />
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}
