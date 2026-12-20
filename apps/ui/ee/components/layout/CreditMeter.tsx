'use client'

import { Appear, FILL } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { RerunOnly } from '@/components/brand/RerunOnly'
import type { WorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { formatCredits } from '@/ee/lib/billing/plans'
import { BookOpenIcon, BotIcon, CoinsIcon, DatabaseIcon, InfoIcon, PlusIcon } from '@/lib/icons'
import { docsUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

type CreditTone = 'ok' | 'low' | 'critical' | 'out'

const LOW_SHARE = 0.25
const CRITICAL_SHARE = 0.1

// `!` because the menu item forces its children to the accent colour on focus, which would wash the warning out.
const TONE_TEXT: Record<CreditTone, string> = { ok: 'text-foreground', low: 'text-warning!', critical: 'text-destructive!', out: 'text-destructive!' }
const TONE_FILL: Record<CreditTone, string> = { ok: 'bg-brand', low: 'bg-warning', critical: 'bg-destructive', out: 'bg-destructive' }

const TONE_FADE = 'transition-colors ease-standard duration-(--motion-fast)'

const PRIMARY_ROW = cn(buttonVariants({ size: 'sm' }), 'w-full justify-center focus:bg-primary/90 focus:text-primary-foreground')

function toneOf(leftMicros: number, wholeMicros: number): CreditTone {
    if (leftMicros <= 0) return 'out'
    const leftShare = leftMicros / wholeMicros
    if (leftShare < CRITICAL_SHARE) return 'critical'
    return leftShare < LOW_SHARE ? 'low' : 'ok'
}

// The "i" ends on the label's last letter in any language: it sits on an invisible copy of the label.
// Beside the menu its panel lines up with the machine's detail, past the edge of the menu's raised
// pieces wherever the label ends; the menu is still scaling in when the "i" is hovered, so the
// distance is measured in its own units.
function offsetToMenuEdge(trigger: HTMLElement): number {
    const menu = trigger.closest<HTMLElement>('[data-slot=dropdown-menu-content]')
    if (!menu) return 0
    const menuBox = menu.getBoundingClientRect()
    const triggerBox = trigger.getBoundingClientRect()
    const scale = menuBox.width / menu.offsetWidth || 1
    const padding = parseFloat(getComputedStyle(menu).paddingInlineEnd) || 0
    const rtl = getComputedStyle(menu).direction === 'rtl'
    const gap = rtl ? triggerBox.left - menuBox.left : menuBox.right - triggerBox.right
    return Math.max(gap / scale - padding, 0)
}

const INFO_BUTTON = 'pointer-events-auto relative -my-1 ms-0.5 flex size-6 justify-center rounded-full p-0 text-muted-foreground focus:bg-transparent focus:text-foreground data-[state=open]:bg-transparent data-[state=open]:text-foreground [&_svg]:size-3.5'

function CostRow({ icon, label, detail }: { icon: ReactNode; label: string; detail?: string }) {
    const t = useTranslations('billing.layout.meter.info')
    return (
        <div className="flex items-center gap-2.5 px-1.5 py-1.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-popover-raised text-muted-foreground shadow-(--shadow-popover-raised) [&_svg]:size-3.5">{icon}</span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">{label}</span>
                {detail && <span className="block text-[11px] text-muted-foreground">{detail}</span>}
            </span>
            <Badge size="xs" tone="neutral">
                {t('spends')}
            </Badge>
        </div>
    )
}

// What credits pay for, and nothing about what they do not: the brand's own AI and the paid data. The AI
// names no model: which one answers changes with the task and with each deploy.
function CreditsExplainer() {
    const t = useTranslations('billing.layout.meter.info')
    return (
        <div className="flex flex-col gap-3 p-1.5">
            <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand-text [&_svg]:size-4">
                    <CoinsIcon />
                </span>
                <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">{t('title')}</span>
                    <span className="block text-xs text-muted-foreground">{t('subtitle')}</span>
                </span>
            </div>
            <div className="flex flex-col rounded-lg bg-popover-sunken p-1">
                <CostRow icon={<BotIcon />} label={t('ownAi')} detail={t('bestModel')} />
                <CostRow icon={<DatabaseIcon />} label={t('paidData')} detail={t('paidDataDetail')} />
            </div>
            <RerunOnly>
                <DropdownMenuItem asChild className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full justify-center focus:bg-muted')}>
                    <a href={docsUrl('/billing#rerun-credits')} target="_blank" rel="noopener noreferrer">
                        <BookOpenIcon />
                        {t('docs')}
                    </a>
                </DropdownMenuItem>
            </RerunOnly>
        </div>
    )
}

// The Rerun credit at a glance in the workspace menu: coworkers spend it without asking, so what is
// left has to be one click away, and turns orange then red before it runs out. The split by AI and
// paid data stays in the billing dialog. `manager` is the organization that hands it out, where one
// does: there is nothing to buy, only someone to ask. On a phone the "i" unfolds its panel under the bar.
export function CreditMeter({ usedMicros, wholeMicros, trial, onOpen, onAdd, manager, isMobile = false }: { usedMicros: number; wholeMicros: number; trial: boolean; onOpen: () => void; onAdd?: () => void; manager?: WorkspaceManager | null; isMobile?: boolean }) {
    const locale = useLocale()
    const t = useTranslations('billing')
    const tManaged = useTranslations('managed')
    const [unfolded, setUnfolded] = useState(false)
    const [panelOffset, setPanelOffset] = useState(0)
    const leftMicros = Math.max(wholeMicros - usedMicros, 0)
    const tone = toneOf(leftMicros, wholeMicros)
    const ratio = wholeMicros > 0 ? Math.min(usedMicros / wholeMicros, 1) : 1
    const label = trial ? t('layout.meter.trialCredits') : t('layout.meter.credits')
    const left = tone === 'out' ? (trial ? t('layout.meter.noTrialCreditsLeft') : t('layout.meter.outOfCredits')) : t('layout.meter.left', { figure: formatCredits(leftMicros, locale) })
    const infoLabel = t('layout.meter.info.open')

    return (
        <div className="-mx-1.5 flex flex-col">
            <div className="relative">
                <DropdownMenuItem onSelect={onOpen} className="flex-col items-stretch gap-2 rounded-lg px-2 py-1.5 text-xs">
                    <span className="flex h-4 items-center justify-between gap-2">
                        <span className="text-muted-foreground">{label}</span>
                        <span className={cn('truncate font-medium tabular-nums', TONE_FADE, TONE_TEXT[tone])}>{left}</span>
                    </span>
                    <span role="progressbar" aria-label={t('layout.meter.ariaUsed')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} className="block h-1.5 w-full overflow-hidden rounded-full bg-muted-foreground/20">
                        <motion.span {...FILL} animate={{ width: `${Math.max(ratio * 100, usedMicros > 0 ? 2 : 0)}%` }} className={cn('block h-full rounded-full', TONE_FADE, TONE_FILL[tone])} />
                    </span>
                </DropdownMenuItem>
                <span className="pointer-events-none absolute start-2 top-1.5 flex h-4 items-center text-xs">
                    <span aria-hidden className="invisible">
                        {label}
                    </span>
                    {isMobile ? (
                        <DropdownMenuItem
                            aria-label={infoLabel}
                            aria-expanded={unfolded}
                            onSelect={event => {
                                event.preventDefault()
                                setUnfolded(value => !value)
                            }}
                            className={cn(INFO_BUTTON, unfolded && 'text-foreground')}
                        >
                            <InfoIcon />
                        </DropdownMenuItem>
                    ) : (
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger
                                aria-label={infoLabel}
                                onPointerEnter={event => setPanelOffset(offsetToMenuEdge(event.currentTarget))}
                                onFocus={event => setPanelOffset(offsetToMenuEdge(event.currentTarget))}
                                className={cn(INFO_BUTTON, '[&>svg:last-child]:hidden')}
                            >
                                <InfoIcon />
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent sideOffset={panelOffset} className="w-80">
                                <CreditsExplainer />
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    )}
                </span>
            </div>
            {manager?.supportEmail && (
                <Appear preset="collapse" show={tone === 'out'} initial={false}>
                    <div className="px-1 pt-1">
                        <DropdownMenuItem asChild className={PRIMARY_ROW}>
                            <a href={`mailto:${manager.supportEmail}`}>{tManaged('contact', { manager: manager.name })}</a>
                        </DropdownMenuItem>
                    </div>
                </Appear>
            )}
            {onAdd && (
                <Appear preset="collapse" show={tone === 'out'} initial={false}>
                    <div className="px-1 pt-1">
                        <DropdownMenuItem onSelect={onAdd} className={PRIMARY_ROW}>
                            {trial ? (
                                t('usage.card.startProNow')
                            ) : (
                                <>
                                    <PlusIcon />
                                    {t('usage.card.addCredits')}
                                </>
                            )}
                        </DropdownMenuItem>
                    </div>
                </Appear>
            )}
            {isMobile && (
                <Appear preset="collapse" show={unfolded} initial={false}>
                    <div className="px-1 pt-1">
                        <div className="rounded-[10px] bg-popover-raised shadow-(--shadow-popover-raised)">
                            <CreditsExplainer />
                        </div>
                    </div>
                </Appear>
            )}
        </div>
    )
}
