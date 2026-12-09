'use client'

import { Badge, type BadgeTone, GlassStatus, InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { REFERRAL_MILESTONES, type ReferralFriend, type ReferralOverview, type ReferralStatus } from '@/ee/lib/billing/referral'
import type { SubscriptionState } from '@/ee/services/billing'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { cn } from '@/lib/utils'

import { shortDate } from '../checkout-copy'
import { usd } from '../parts'

const STATUS_TONE: Record<ReferralStatus, BadgeTone> = { subscribed: 'green', trial: 'brand', signed_up: 'neutral', canceled: 'neutral' }

function ReferralLinkField({ link }: { link: string }) {
    const t = useTranslations('billing.plan.referrals')
    const { copied, copy } = useCopy()
    return (
        <InputGroup className="h-10">
            <InputGroupInput readOnly value={link.replace(/^https?:\/\//, '')} aria-label={t('linkLabel')} className="font-mono text-xs" onFocus={event => event.currentTarget.select()} />
            <InputGroupAddon align="inline-end">
                <InputGroupButton size="sm" variant="secondary" onClick={() => copy(link)}>
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
                    {copied ? t('copied') : t('copy')}
                </InputGroupButton>
            </InputGroupAddon>
        </InputGroup>
    )
}

// The house progress bar with the steps worth reaching on it: a dot per milestone, checked once passed.
function MonthsMilestones({ earned, cap }: { earned: number; cap: number }) {
    const t = useTranslations('billing.plan.referrals')
    return (
        <div className="relative pt-1 pb-6">
            <Progress value={(Math.min(earned, cap) / cap) * 100} size="md" label={t('progressLabel', { earned, cap })} />
            {REFERRAL_MILESTONES.map(step => {
                const reached = earned >= step
                return (
                    <span key={step} aria-hidden className="absolute top-px flex -translate-x-1/2 flex-col items-center gap-1.5 last:translate-x-[-100%] last:items-end rtl:translate-x-1/2 last:rtl:translate-x-full" style={{ insetInlineStart: `${(step / cap) * 100}%` }}>
                        {reached ? (
                            <span className="flex rounded-full ring-2 ring-background">
                                <GlassStatus size="xs" />
                            </span>
                        ) : (
                            <span className="size-3 rounded-full bg-muted ring-2 ring-background" />
                        )}
                        <span className={cn('text-[10px] tabular-nums', reached ? 'text-foreground' : 'text-muted-foreground')}>{step}</span>
                    </span>
                )
            })}
        </div>
    )
}

function FriendRow({ friend }: { friend: ReferralFriend }) {
    const t = useTranslations('billing.plan.referrals.status')
    const label = friend.name ?? friend.email ?? ''
    return (
        <li className="flex items-center gap-3 px-3 py-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground uppercase ring-1 ring-border">{label.slice(0, 1)}</span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{label}</p>
                {friend.name && friend.email && <p className="truncate text-xs text-muted-foreground">{friend.email}</p>}
            </div>
            <Badge size="xs" tone={STATUS_TONE[friend.status]} className={cn('shrink-0', friend.status === 'canceled' && 'opacity-60')}>
                {t(friend.status)}
            </Badge>
        </li>
    )
}

function FriendList({ friends, more }: { friends: ReferralFriend[]; more: number }) {
    const t = useTranslations('billing.plan.referrals')
    return (
        <ul className="flex flex-col divide-y divide-border rounded-xl bg-background/60 ring-1 ring-border">
            {friends.map(friend => (
                <FriendRow key={friend.id} friend={friend} />
            ))}
            {more > 0 && <li className="px-3 py-2.5 text-xs text-muted-foreground">{t('more', { count: more })}</li>}
        </ul>
    )
}

export function ReferralsSkeleton() {
    return (
        <>
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-[8.375rem] w-full rounded-xl" />
            <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-[6.5rem] w-full rounded-xl" />
            </div>
        </>
    )
}

// The link, the months earned on their 1 · 3 · 6 · 12 track with the invoice they come off, then the
// friends. The dialog's header carries the title and the offer.
export function ReferralsPane({ overview, nextInvoice }: { overview: ReferralOverview; nextInvoice: SubscriptionState['nextInvoice'] }) {
    const locale = useLocale()
    const t = useTranslations('billing')
    const capped = overview.monthsEarned >= overview.cap

    return (
        <div className="flex flex-col gap-5">
            {capped && <p className="rounded-xl bg-background/60 px-4 py-3 text-sm text-muted-foreground ring-1 ring-border">{t('plan.referrals.capped', { cap: overview.cap })}</p>}
            <ReferralLinkField link={overview.link} />
            <div className={cn('flex flex-col gap-3 rounded-xl bg-background/60 px-4 pt-3 ring-1 ring-border', !nextInvoice && 'pb-3')}>
                <div className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="font-medium">{t('plan.referrals.freeMonths')}</span>
                    <span className="tabular-nums">{t('plan.referrals.monthsOf', { earned: overview.monthsEarned, cap: overview.cap })}</span>
                </div>
                <MonthsMilestones earned={overview.monthsEarned} cap={overview.cap} />
                {nextInvoice && (
                    <div className="-mx-4 flex items-baseline justify-between gap-4 border-t px-4 py-3 text-sm">
                        <span className="text-muted-foreground">{t('plan.nextInvoice')}</span>
                        <span className="text-end tabular-nums">{`${shortDate(nextInvoice.at, locale)} · ${usd(nextInvoice.amountCents)}`}</span>
                    </div>
                )}
            </div>
            <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">{t('plan.referrals.friends')}</p>
                {overview.friends.length > 0 ? <FriendList friends={overview.friends} more={overview.moreFriends} /> : <p className="rounded-xl bg-background/60 px-4 py-6 text-center text-xs text-muted-foreground ring-1 ring-border">{t('plan.referrals.empty')}</p>}
            </div>
        </div>
    )
}
