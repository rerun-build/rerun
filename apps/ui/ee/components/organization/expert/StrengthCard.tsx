'use client'

import { formatList, formatNumber, longDate } from '@rerun/i18n/format'
import { Gauge, GlassStatus } from '@rerun/ui/primitives'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { EXPERT_DETAILS, expertListingOf, missingExpertDetails, type ExpertDetail, type ExpertListing, type ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { openCrisp } from '@/lib/crisp'
import { BadgeCheck, ClockIcon, ExternalLinkIcon, EyeOffIcon, LockIcon, PlusIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

import { WHITE_CARD } from '../page/ConsolePage'
import type { Press } from './profile-parts'

const PROGRESS = { text: 'text-info', soft: 'bg-info/10' }
const PUT_AWAY = { text: 'text-muted-foreground', soft: 'bg-muted' }
const HIDDEN = { text: 'text-warning', soft: 'bg-warning/10' }

const TONE: Record<ExpertListing, { text: string; soft: string }> = {
    incomplete: PROGRESS,
    ready: PROGRESS,
    waitingPlan: PROGRESS,
    onRequest: PROGRESS,
    live: { text: 'text-success', soft: 'bg-success/10' },
    off: PUT_AWAY,
    declined: PUT_AWAY,
    late: HIDDEN,
    lapsed: HIDDEN,
    suspended: HIDDEN,
}

function ListingIcon({ listing }: { listing: ExpertListing }) {
    if (listing === 'live') return <BadgeCheck className="size-4 shrink-0" />
    if (listing === 'ready') return <GlassStatus tone="info" glyph="check" size="xs" />
    if (listing === 'waitingPlan' || listing === 'onRequest') return <ClockIcon className="size-4 shrink-0" />
    if (listing === 'off' || listing === 'declined') return <EyeOffIcon className="size-4 shrink-0" />
    return <LockIcon className="size-4 shrink-0" />
}

type StrengthCardProps = {
    profile: ExpertProfile
    email: string | null
    submitting: boolean
    onSubmit: Press
    onTakeOff: Press
    // The window that sets a detail still missing.
    fill: (detail: ExpertDetail) => Press
}

// How complete the profile is, where it stands, what is missing (each opens its window) and the one thing to do next.
export function StrengthCard({ profile, email, submitting, onSubmit, onTakeOff, fill }: StrengthCardProps) {
    const t = useTranslations('organization.expert')
    const locale = useLocale()
    const listing = expertListingOf(profile)
    const missing = missingExpertDetails(profile)
    const total = EXPERT_DETAILS.length
    const done = total - missing.length
    const tone = TONE[listing]
    return (
        <section className={cn(WHITE_CARD, 'flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:gap-6 sm:p-6')}>
            <div className={cn('relative flex size-24 shrink-0 items-center justify-center rounded-full', tone.soft)}>
                <Gauge ratio={Math.max(done / total, 0.02)} complete={done === total} strokeWidth={1.6} className={cn('absolute inset-1 size-[5.5rem]', tone.text)} />
                {done < total && (
                    <span className="flex flex-col items-center leading-none">
                        <span className="text-xl font-semibold tabular-nums">{formatNumber(done / total, locale, { style: 'percent', maximumFractionDigits: 0 })}</span>
                        <span className="mt-1 max-w-16 truncate text-[11px] text-muted-foreground">{t('strength.caption')}</span>
                    </span>
                )}
            </div>
            <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-0.5">
                    <p className={cn('flex items-center gap-1.5 text-base font-semibold', tone.text)}>
                        <ListingIcon listing={listing} />
                        <span className="min-w-0 text-foreground">{t(`strength.${listing}.title`)}</span>
                    </p>
                    <p className="text-sm text-pretty text-muted-foreground">
                        <ListingLine profile={profile} listing={listing} missing={formatList(missing.map(detail => t(`details.${detail}`)), locale)} date={profile.planStartsAt && longDate(profile.planStartsAt, locale)} />
                    </p>
                </div>
                <ul className="flex flex-wrap gap-1.5">
                    {EXPERT_DETAILS.map(detail => (
                        <li key={detail}>
                            {!missing.includes(detail) ? (
                                <span className="flex items-center gap-1.5 rounded-full bg-success/10 py-1 ps-1.5 pe-2.5 text-xs text-success">
                                    <GlassStatus tone="success" size="xs" />
                                    {t(`details.${detail}`)}
                                </span>
                            ) : listing === 'declined' ? (
                                <span className="flex rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground">{t(`details.${detail}`)}</span>
                            ) : (
                                <button type="button" onClick={fill(detail)} className="flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:border-foreground/30 hover:text-foreground">
                                    <PlusIcon className="size-3.5" />
                                    {t(`details.${detail}`)}
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
                <NextStep listing={listing} slug={profile.slug} email={email} submitting={submitting} onSubmit={onSubmit} onTakeOff={onTakeOff} />
            </div>
        </section>
    )
}

function ListingLine({ profile, listing, missing, date }: { profile: ExpertProfile; listing: ExpertListing; missing: string; date: string | null }) {
    const t = useTranslations('organization.expert.strength')
    switch (listing) {
        case 'incomplete':
            return date ? t('incomplete.trialLine', { date }) : t('incomplete.line', { details: missing })
        case 'ready':
            if (profile.plan === 'paid') return t('ready.live')
            if (profile.plan === 'onRequest') return t('ready.onRequest')
            return profile.plan === 'none' || profile.plan === 'trial' ? t('ready.waiting') : t('ready.held')
        case 'waitingPlan':
            return date ? t('waitingPlan.dateLine', { date }) : t('waitingPlan.line')
        default:
            return t(`${listing}.line`)
    }
}

type NextStepProps = Pick<StrengthCardProps, 'email' | 'submitting' | 'onSubmit' | 'onTakeOff'> & { listing: ExpertListing; slug: string | null }

function NextStep({ listing, slug, email, submitting, onSubmit, onTakeOff }: NextStepProps) {
    const t = useTranslations('organization.expert.strength')
    const actions: Partial<Record<ExpertListing, ReactNode>> = {
        ready: <SubmitButton loading={submitting} onSubmit={onSubmit} />,
        off: <SubmitButton loading={submitting} onSubmit={onSubmit} />,
        waitingPlan: <BillingLink label={t('waitingPlan.cta')} />,
        late: <BillingLink label={t('late.cta')} />,
        lapsed: <BillingLink label={t('lapsed.cta')} />,
        live: slug && (
            <>
                <Button variant="outline" className="rounded-full" asChild>
                    <a href={landingUrl(`/community/experts/${slug}`)} target="_blank" rel="noopener noreferrer">
                        {t('live.cta')}
                        <ExternalLinkIcon className="size-3.5" />
                    </a>
                </Button>
                <Button variant="ghost" className="rounded-full text-muted-foreground" onClick={onTakeOff}>
                    {t('live.hide')}
                </Button>
            </>
        ),
    }
    const asksRerun = listing === 'onRequest' || listing === 'declined'
    const action = asksRerun && SUPPORT_CHAT_ENABLED ? <ContactButton email={email} /> : actions[listing]
    return action ? <div className="flex flex-wrap gap-2 pt-1">{action}</div> : null
}

export function SubmitButton({ loading, onSubmit, size }: { loading: boolean; onSubmit: Press; size?: 'sm' }) {
    const t = useTranslations('organization.expert.strength')
    return (
        <Button size={size} className="rounded-full" loading={loading} onClick={onSubmit}>
            {t('submit')}
        </Button>
    )
}

function BillingLink({ label }: { label: string }) {
    return (
        <Button className="rounded-full" asChild>
            <Link href={CONSOLE_SECTIONS.billing!}>{label}</Link>
        </Button>
    )
}

function ContactButton({ email }: { email: string | null }) {
    const t = useTranslations('organization.expert.strength')
    return (
        <Button variant="outline" className="rounded-full" onClick={() => openCrisp(email)}>
            {t('contact')}
        </Button>
    )
}
