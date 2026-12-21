'use client'

import { formatDate, formatNumber } from '@rerun/i18n/format'
import { brandIconFilter } from '@rerun/ui/brand-icon'
import { CardAvatar } from '@rerun/ui/chat'
import type { ReferralView } from '@rerun/contracts'
import { GlassStatus, useClientValue } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { toast } from 'sonner'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { DEEP_BAND_COLORS, ShaderBand } from '@/components/ui/shader-band'
import { activityLevel, weekColumns, type AccountYear, type ActivityDay } from '@/lib/account/year'
import { ChevronRight, CopyIcon, DownloadIcon, LinkIcon } from '@/lib/icons'
import { linkedInShareUrl, xPostUrl } from '@/lib/share-links'
import { cn } from '@/lib/utils'

// The card is drawn at its layout size and saved at the width X and LinkedIn show a link's picture.
const CARD_WIDTH = 1200
const COPIED_MS = 1600
const WHITE_HEAT = ['bg-white/12', 'bg-white/35', 'bg-white/55', 'bg-white/78', 'bg-white']
const FRIENDS_SHOWN = 3

export type CardPerson = { name: string; avatarUrl: string | null }

// The whole year, a column a week, as small as on a contribution graph, the months under it.
function CardGraph({ days }: { days: ActivityDay[] }) {
    const locale = useLocale()
    const weeks = weekColumns(days)
    const busiest = Math.max(0, ...days.map(day => day.runs))
    return (
        <div aria-hidden>
            <div className="flex items-start gap-[0.35cqw]">
                {weeks.map(week => (
                    <div key={week[0].date} className="flex flex-1 flex-col gap-[0.35cqw]">
                        {week.map(day => (
                            <span key={day.date} className={cn('block aspect-square w-full rounded-[0.3cqw]', WHITE_HEAT[activityLevel(day.runs, busiest)])} />
                        ))}
                    </div>
                ))}
            </div>
            <div className="mt-[1.2cqw] flex gap-[0.35cqw]">
                {weeks.map((week, index) => {
                    const first = week.find(day => day.date.endsWith('-01'))
                    return (
                        <span key={week[0].date} className="relative h-[1.8cqw] flex-1">
                            {first && index > 0 && index < weeks.length - 2 && (
                                <span className="absolute start-0 top-0 text-[1.7cqw] leading-none whitespace-nowrap text-white/60">{formatDate(`${first.date}T12:00:00Z`, locale, { month: 'short' })}</span>
                            )}
                        </span>
                    )
                })}
            </div>
        </div>
    )
}

// The picture that is posted, and the preview of the person's referral link: what their coworkers did
// over the year, nothing of the workspace (its name, its clients). The brand's mark and address stay
// on it, whoever sees it saved and posted.
export function YearShareCard({ person, year, label, topPercent, host, cardRef, className }: { person: CardPerson; year: Omit<AccountYear, 'crew'>; label: number; topPercent: number | null; host: string; cardRef?: RefObject<HTMLElement | null>; className?: string }) {
    const t = useTranslations('account.overview.card')
    const locale = useLocale()
    const brand = useBrand()
    const hours = { value: t('hoursValue', { hours: formatNumber(year.hoursWorked, locale) }), label: t('hoursLabel') }
    const runs = { value: formatNumber(year.runs, locale), label: t('runsLabel', { count: year.runs }) }
    const figures =
        topPercent !== null
            ? [{ value: t('topValue', { percent: formatNumber(topPercent, locale) }), label: t('topLabel', { brand: brand.name }) }, hours, runs]
            : [hours, runs, { value: formatNumber(year.activeDays, locale), label: t('daysLabel', { count: year.activeDays }) }]

    return (
        <figure ref={cardRef} className={cn('@container relative isolate aspect-[1200/630] overflow-hidden rounded-xl text-white shadow-sm', className)}>
            <ShaderBand colors={DEEP_BAND_COLORS} fade={false} capturable />
            <div className="relative flex h-full flex-col justify-between gap-[3.5cqw] p-[4.5cqw]">
                <div className="flex items-center gap-[2.6cqw]">
                    <CardAvatar src={person.avatarUrl} name={person.name} className="size-[7.5cqw] shrink-0 rounded-full bg-white text-[2.6cqw] text-brand" />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-[4.2cqw] leading-none font-semibold tracking-tight">{person.name}</p>
                        <p className="mt-[1cqw] truncate text-[2.2cqw] leading-none text-white/75">{t('subtitle', { year: label })}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-[1.2cqw]">
                        <BrandLogo size="sm" className="size-[5cqw]" />
                        <span className="text-[2.4cqw] leading-none font-semibold tracking-tight">{host}</span>
                    </div>
                </div>
                <CardGraph days={year.days} />
                <div className="flex items-end gap-[5cqw] border-t border-white/15 pt-[2.4cqw]">
                    {figures.map(figure => (
                        <div key={figure.label} className="min-w-0">
                            <p className="text-[4.8cqw] leading-none font-semibold tracking-tight tabular-nums">{figure.value}</p>
                            <p className="mt-[1cqw] truncate text-[2cqw] leading-none text-white/75">{figure.label}</p>
                        </div>
                    ))}
                </div>
            </div>
        </figure>
    )
}

function NetworkLogo({ src }: { src: string }) {
    return <img src={src} alt="" className="size-4 shrink-0 object-contain" style={{ filter: brandIconFilter(src) }} />
}

function useCopied() {
    const [copied, setCopied] = useState<'image' | 'link' | null>(null)
    const timer = useRef<number | null>(null)
    useEffect(() => () => {
        if (timer.current) window.clearTimeout(timer.current)
    }, [])
    const mark = (what: 'image' | 'link') => {
        setCopied(what)
        if (timer.current) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(null), COPIED_MS)
    }
    return { copied, mark }
}

// Who signed up through the person's link: the count reads alone, the line says how far they went.
function Referrals({ referral, onOpen }: { referral: ReferralView; onOpen: () => void }) {
    const t = useTranslations('account.overview.referrals')
    const total = referral.friends.length + referral.moreFriends
    const count = (status: string) => referral.friends.filter(friend => friend.status === status).length
    const detail = total === 0 ? t('none') : referral.moreFriends > 0 ? t('months', { count: referral.monthsEarned }) : t('statuses', { subscribed: count('subscribed'), trial: count('trial') })
    return (
        <button
            type="button"
            onClick={onOpen}
            className="group/referrals flex w-full min-w-0 items-center gap-3 rounded-xl bg-muted/50 p-3 text-start transition-colors duration-(--motion-fast) ease-standard outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
            {total > 0 && (
                <div className="flex shrink-0">
                    {referral.friends.slice(0, FRIENDS_SHOWN).map((friend, index) => (
                        <CardAvatar key={friend.id} name={friend.name ?? friend.email ?? '?'} className={cn('size-8 rounded-full text-[11px] ring-2 ring-background', index > 0 && '-ms-1.5')} />
                    ))}
                </div>
            )}
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{t('count', { count: total })}</p>
                <p className="truncate text-xs text-muted-foreground">{detail}</p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-colors duration-(--motion-fast) ease-standard group-hover/referrals:text-foreground rtl:rotate-180" />
        </button>
    )
}

async function cardPicture(card: HTMLElement | null): Promise<Blob> {
    if (!card) throw new Error('the card is not on the page')
    const { domToBlob } = await import('modern-screenshot')
    // The clone keeps a <figure>'s default margin, which would shift the picture inside its frame.
    return domToBlob(card, { scale: CARD_WIDTH / card.offsetWidth, type: 'image/png', style: { margin: '0' } })
}

// The card of the year, ready to post, with what posts it beside it: nothing to open, nothing to come
// back from. Where the workspace can refer a friend, every share carries the person's referral link,
// and the count of who signed up with it opens Invite a friend.
export function YearCard({ person, year, label, topPercent, referral, cardLink, onReferrals }: { person: CardPerson; year: AccountYear; label: number; topPercent: number | null; referral: ReferralView | null; cardLink: string | null; onReferrals: () => void }) {
    const t = useTranslations('account.overview.share')
    const card = useRef<HTMLElement>(null)
    const { copied, mark } = useCopied()
    const origin = useClientValue(() => window.location.host, '')
    const host = referral?.host.split('/')[0] ?? origin
    const text = t('postText', { year: label, brand: useBrand().name })

    const copyLink = (link: string) =>
        navigator.clipboard.writeText(link).then(
            () => mark('link'),
            () => toast.error(t('copyFailed')),
        )

    const download = () =>
        cardPicture(card.current).then(
            blob => {
                const url = URL.createObjectURL(blob)
                const anchor = document.createElement('a')
                anchor.href = url
                anchor.download = t('fileName', { year: label })
                anchor.click()
                URL.revokeObjectURL(url)
            },
            () => toast.error(t('pictureFailed')),
        )

    // Without a clipboard (plain http) or ClipboardItem (an older Firefox) the call throws at once.
    const copyImage = async () => {
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardPicture(card.current) })])
            mark('image')
        } catch {
            toast.error(t('pictureFailed'))
        }
    }

    const post = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

    return (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 @3xl:grid-cols-[minmax(0,1fr)_19rem]">
            <YearShareCard person={person} year={year} label={label} topPercent={topPercent} host={host} cardRef={card} />
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-y-4">
                <div>
                    <div className="mb-3">
                        <h3 className="text-sm font-medium text-foreground">{t('title')}</h3>
                        <p className="text-xs text-muted-foreground">{referral ? t('withLink') : t('withoutLink')}</p>
                    </div>
                    {referral && (
                        <div className="mb-2 flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 py-1 ps-3 pe-1">
                            <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{referral.link.replace(/^https?:\/\//, '')}</span>
                            <Button variant="ghost" size="sm" onClick={() => copyLink(cardLink ?? referral.link)} aria-label={t('copyLink')}>
                                {copied === 'link' ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
                                {copied === 'link' ? t('copied') : t('copy')}
                            </Button>
                        </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                        {referral && (
                            <>
                                <Button size="sm" onClick={() => post(xPostUrl(text, cardLink ?? referral.link))}>
                                    <img src="/services/x.svg" alt="" className="size-4 shrink-0 object-contain invert dark:invert-0" />
                                    {t('postX')}
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => post(linkedInShareUrl(cardLink ?? referral.link))}>
                                    <NetworkLogo src="/services/linkedin.svg" />
                                    {t('linkedin')}
                                </Button>
                            </>
                        )}
                        <Button variant="outline" size="sm" onClick={download}>
                            <DownloadIcon className="size-4" />
                            {t('download')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={copyImage}>
                            {copied === 'image' ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
                            {copied === 'image' ? t('copied') : t('copyImage')}
                        </Button>
                    </div>
                </div>
                {referral && <Referrals referral={referral} onOpen={onReferrals} />}
            </div>
        </div>
    )
}
