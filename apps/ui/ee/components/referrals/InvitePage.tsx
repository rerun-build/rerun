'use client'

import { usePriceText } from '@/hooks/usePriceText'
import { shortDate } from '@rerun/i18n/format'
import { CardAvatar } from '@rerun/ui/chat'
import { Orb } from '@rerun/ui/foreman'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { Badge, GlassStatus, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { ReadError } from '@/components/ui/read-error'
import { DeepBand } from '@/components/ui/shader-band'
import { Skeleton } from '@/components/ui/skeleton'
import { getSubscriptionStateAction } from '@/ee/actions/billing.actions'
import { REFERRAL_MILESTONES, type ReferralFriend, type ReferralOverview, type ReferralStatus } from '@/ee/lib/billing/referral'
import type { SubscriptionState } from '@/ee/services/billing'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError } from '@/hooks/useErrorText'
import { readProfile } from '@/lib/auth/user-profile'
import { CopyIcon, MailIcon, UserPlus } from '@/lib/icons'
import { linkedInShareUrl, xPostUrl } from '@/lib/share-links'
import { useCopy } from '@/lib/use-copy'
import { cn } from '@/lib/utils'
import { useSession } from '@/supabase/session/SessionProvider'

import { useReferrals } from '../dialogs/billing/referrals/useReferrals'

const STATUS_TONE: Record<ReferralStatus, BadgeTone> = { subscribed: 'green', trial: 'brand', signed_up: 'neutral', canceled: 'neutral' }

const SHARE_BUTTON = 'justify-start @md:justify-center'

function FriendRow({ friend }: { friend: ReferralFriend }) {
    const t = useTranslations('billing.invite.friends')
    const locale = useLocale()
    const name = friend.name ?? friend.email ?? ''
    return (
        <PanelRow
            leading={<CardAvatar name={name} className="size-8 shrink-0 rounded-full text-[11px]" />}
            title={name}
            description={t(`line.${friend.status}`, { date: shortDate(friend.since, locale) })}
            actions={
                <Badge size="xs" tone={STATUS_TONE[friend.status]} className="shrink-0">
                    {t(`badge.${friend.status}`)}
                </Badge>
            }
        />
    )
}

function Friends({ overview }: { overview: ReferralOverview }) {
    const t = useTranslations('billing.invite.friends')
    const total = overview.friends.length + overview.moreFriends
    return (
        <PanelSection label={total ? t('title', { count: total }) : t('emptyTitle')}>
            {total ? (
                <PanelList>
                    {overview.friends.map(friend => (
                        <FriendRow key={friend.id} friend={friend} />
                    ))}
                    {overview.moreFriends > 0 && <PanelRow description={t('more', { count: overview.moreFriends })} />}
                </PanelList>
            ) : (
                <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-xs text-pretty text-muted-foreground">{t('empty')}</p>
            )}
        </PanelSection>
    )
}

// The twelve months the person can earn, the earned ones filled, the milestones numbered.
function MonthsTrack({ earned, cap }: { earned: number; cap: number }) {
    const t = useTranslations('billing.invite.months')
    return (
        <div className="grid grid-cols-12 gap-1" role="img" aria-label={t('title', { count: earned, cap })}>
            {Array.from({ length: cap }, (_, index) => {
                const month = index + 1
                const milestone = (REFERRAL_MILESTONES as readonly number[]).includes(month)
                return (
                    <div key={month} className="grid gap-1.5">
                        <span className={cn('h-2 rounded-full transition-colors duration-(--motion-fast) ease-standard', month <= earned ? 'bg-brand' : 'bg-foreground/10')} />
                        <span className={cn('text-center text-[10px] leading-none tabular-nums', !milestone && 'invisible', month <= earned ? 'font-medium text-foreground' : 'text-muted-foreground')}>{month}</span>
                    </div>
                )
            })}
        </div>
    )
}

function Months({ overview, nextInvoice }: { overview: ReferralOverview; nextInvoice: SubscriptionState['nextInvoice'] }) {
    const money = usePriceText()
    const t = useTranslations('billing.invite.months')
    const locale = useLocale()
    const earned = overview.monthsEarned
    const detail =
        earned >= overview.cap
            ? t('capped', { cap: overview.cap })
            : !earned
              ? t('none')
              : nextInvoice
                ? t('nextInvoice', { date: shortDate(nextInvoice.at, locale), amount: money(nextInvoice.amountCents) })
                : t('earned')
    return (
        <PanelSection label={t('title', { count: earned, cap: overview.cap })} description={detail}>
            <div className="rounded-xl bg-muted/50 px-4 pt-4 pb-3">
                <MonthsTrack earned={earned} cap={overview.cap} />
            </div>
        </PanelSection>
    )
}

function LinkField({ link }: { link: string }) {
    const t = useTranslations('billing.invite')
    const { copied, copy } = useCopy()
    const shown = link.replace(/^https?:\/\//, '')
    const code = shown.slice(shown.lastIndexOf('/') + 1)
    return (
        <div className="flex min-w-0 items-center gap-2 rounded-xl bg-black/20 py-1 ps-3 pe-1 ring-1 ring-white/15">
            {/* On a phone the link wraps before its code, never inside it: it reads whole. */}
            <span className="min-w-0 flex-1 font-mono text-[13px] break-words text-white/90 @sm:text-sm">
                {shown.slice(0, shown.length - code.length)}
                <wbr />
                <span className="whitespace-nowrap">{code}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => copy(link)} aria-label={copied ? t('copied') : t('copyLink')} className="shrink-0 text-white hover:bg-white/15 hover:text-white">
                {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
                {copied ? t('copied') : t('copy')}
            </Button>
        </div>
    )
}

// The three ways out, solid on the band so they read as the thing to do, each with its network's mark.
function ShareButtons({ link }: { link: string }) {
    const t = useTranslations('billing.invite')
    const brand = useBrand().name
    const post = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')
    const mail = `mailto:?subject=${encodeURIComponent(t('mailSubject', { brand }))}&body=${encodeURIComponent(t('mailBody', { brand, link }))}`
    return (
        <div className="grid gap-2 @md:grid-cols-3">
            <Button variant="band" size="lg" className={SHARE_BUTTON} onClick={() => post(xPostUrl(t('postText', { brand }), link))}>
                <img src="/services/x.svg" alt="" className="size-4 shrink-0 object-contain" />
                {t('postX')}
            </Button>
            <Button variant="band" size="lg" className={SHARE_BUTTON} onClick={() => post(linkedInShareUrl(link))}>
                <img src="/services/linkedin.svg" alt="" className="size-4 shrink-0 object-contain" />
                {t('linkedin')}
            </Button>
            <Button variant="band" size="lg" className={SHARE_BUTTON} asChild>
                <a href={mail}>
                    <MailIcon className="size-4 shrink-0 text-brand" />
                    {t('email')}
                </a>
            </Button>
        </div>
    )
}

function OfferTag({ who }: { who: 'me' | 'friend' }) {
    const t = useTranslations('billing.invite')
    const { session } = useSession()
    const profile = session?.user ? readProfile(session.user) : null
    return (
        <span className="flex items-center gap-2 rounded-full bg-white/15 py-1 ps-1 pe-3 text-xs font-semibold whitespace-nowrap ring-1 ring-white/25 backdrop-blur-md">
            {who === 'me' ? (
                <CardAvatar src={profile?.avatarUrl} name={profile?.name || session?.user?.email || ''} className="size-6 rounded-full bg-white text-[9px] text-brand" />
            ) : (
                <span className="flex size-6 items-center justify-center rounded-full bg-white text-brand">
                    <UserPlus className="size-3.5" />
                </span>
            )}
            {who === 'me' ? t('tagMe') : t('tagFriend')}
        </span>
    )
}

// The Chief of Staff hands out the months: its head in the band's light, a tag on each side of it.
function ChiefOfStaffScene() {
    return (
        <div aria-hidden className="pointer-events-none relative hidden h-full min-h-64 @2xl:block">
            <Appear preset="lift" delay={0.2} className="absolute top-1/2 left-1/2 -translate-1/2">
                <span className="block drop-shadow-[0_18px_28px_rgb(0_0_0/0.45)]">
                    <Orb size={132} state="speaking" facing="left" />
                </span>
            </Appear>
            <Appear preset="pop" delay={0.45} className="absolute top-0 left-0">
                <OfferTag who="friend" />
            </Appear>
            <Appear preset="pop" delay={0.6} className="absolute right-0 bottom-0">
                <OfferTag who="me" />
            </Appear>
        </div>
    )
}

function OfferBand({ link }: { link: string }) {
    const t = useTranslations('billing.invite')
    return (
        <DeepBand>
            <div aria-hidden className="pointer-events-none absolute end-3 top-3 drop-shadow-[0_10px_16px_rgb(0_0_0/0.4)] @2xl:hidden">
                <Orb size={64} state="speaking" facing="left" />
            </div>
            <div className="relative grid gap-4 p-5 @2xl:grid-cols-[minmax(0,1fr)_17rem] @2xl:p-7">
                <div className="grid min-w-0 content-start gap-5">
                    <div>
                        <p className="pe-16 text-2xl leading-[1.1] font-bold tracking-tight text-balance @lg:text-3xl @2xl:pe-0">{t('title')}</p>
                        <p className="mt-2 text-sm text-pretty text-white/80">{t('rule')}</p>
                    </div>
                    <div className="grid gap-2.5">
                        <ShareButtons link={link} />
                        <LinkField link={link} />
                    </div>
                </div>
                <ChiefOfStaffScene />
            </div>
        </DeepBand>
    )
}

function InviteSkeleton() {
    return (
        <div className="grid gap-6 p-4">
            <Skeleton className="h-72 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
        </div>
    )
}

// Invite a friend, a page of My account: the offer first, on the brand's band, with the link and the
// three ways to send it, the Chief of Staff handing a month to each side; then the months earned and
// the invoice they come off, then the friends with where each one stands.
export function InvitePage() {
    const { overview, error, retry } = useReferrals()
    const subscription = useActionRead('invite-next-invoice', async () => {
        const result = await getSubscriptionStateAction()
        if (!result.ok) throw new RefusalError(result)
        return result.state
    })

    if (error) return <ReadError error={error} onRetry={retry} />
    if (!overview) return <InviteSkeleton />
    return <InviteView overview={overview} nextInvoice={subscription.data?.nextInvoice ?? null} />
}

// The page once read: what the gallery and the lab mount with their own figures.
export function InviteView({ overview, nextInvoice }: { overview: ReferralOverview; nextInvoice: SubscriptionState['nextInvoice'] }) {
    return (
        <div className="@container grid min-w-0 gap-6 p-4">
            <OfferBand link={overview.link} />
            <Appear preset="rise" delay={staggerDelay(1)}>
                <Months overview={overview} nextInvoice={nextInvoice} />
            </Appear>
            <Appear preset="rise" delay={staggerDelay(2)}>
                <Friends overview={overview} />
            </Appear>
        </div>
    )
}
