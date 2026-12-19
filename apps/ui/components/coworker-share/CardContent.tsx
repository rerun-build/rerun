'use client'

import { dayAndMonth, formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { hourMoodOf, jobOf, peakHour, type CoworkerShareCardId } from '@/lib/coworker-share/stats'

import { AppLogoTile, HourBars, HourScale, INK, InviteCrew, SHARED_APPS, ScaledBuddy, Signature, WEEK_HOURS, colorOf, tint, u, type CardContentProps } from './parts'

const FACE_CARDS: CoworkerShareCardId[] = ['portrait', 'start', 'invite']

// A pastel of its colour, a white window, and a bubble where it speaks in the first person.
export function CardContent({ card, stats, format }: CardContentProps) {
    const t = useTranslations('coworkerShare')
    const locale = useLocale()
    const brand = useBrand()
    const color = colorOf(stats)
    const square = format === 'square'
    const job = jobOf(stats)
    const peak = peakHour(stats.hourly)
    const mood = hourMoodOf(peak)
    const apps = stats.apps.slice(0, SHARED_APPS)
    const deep = tint(color, 72, INK)
    const since = dayAndMonth(stats.since, locale)
    const face = FACE_CARDS.includes(card)

    const say: Record<CoworkerShareCardId, string> = {
        portrait: t('card.voice.portrait', { name: stats.name, owner: stats.owner, job: t(`job.${job}.me`) }),
        start: t('card.voice.start', { name: stats.name, job: t(`job.${job}.me`) }),
        work: t('card.voice.work', { since, hours: formatNumber(stats.hours, locale), owner: stats.owner }),
        apps: t('card.voice.apps', { app: apps[0]?.name ?? '', count: apps[0]?.calls ?? 0 }),
        hour: t('card.voice.hour', { mood: t(`mood.${mood}.me`), hour: peak }),
        invite: t('card.voice.invite', { owner: stats.owner, brand: brand.name }),
    }

    const window: Record<CoworkerShareCardId, () => ReactNode> = {
        portrait: renderFace,
        start: renderFace,
        invite: renderFace,
        work: () => (
            <div className="flex h-full flex-col items-center justify-center text-center" style={{ color: deep, gap: u(2) }}>
                <span style={{ fontSize: u(4), fontWeight: 600, opacity: 0.7 }}>{t('card.sinceDay', { since })}</span>
                <span className="tabular-nums" style={{ fontSize: u(square ? 22 : 26), lineHeight: 0.9, fontWeight: 700, letterSpacing: '-0.05em' }}>
                    {t('card.hours', { hours: formatNumber(stats.hours, locale) })}
                </span>
                <span style={{ fontSize: u(4.6), fontWeight: 600 }}>{t('card.ofWork')}</span>
                <div className="flex flex-wrap justify-center" style={{ gap: u(2), marginTop: u(3) }}>
                    {[t('card.runs', { runs: stats.runs }), t('card.weeks', { weeks: Math.round(stats.hours / WEEK_HOURS) })].map(label => (
                        <span key={label} className="rounded-full" style={{ paddingInline: u(3), paddingBlock: u(1.4), fontSize: u(3.4), fontWeight: 600, background: tint(color, 14) }}>
                            {label}
                        </span>
                    ))}
                </div>
            </div>
        ),
        apps: () => (
            <div className="grid h-full grid-cols-2 content-center" style={{ gap: u(3), padding: u(5), color: deep }}>
                {apps.map(app => (
                    <div key={app.slug} className="flex min-w-0 flex-col items-center" style={{ gap: u(1.4) }}>
                        <AppLogoTile app={app} size={square ? 14 : 19} />
                        <span className="max-w-full truncate" style={{ fontSize: u(4.2), fontWeight: 650 }}>
                            {app.name}
                        </span>
                        <span className="tabular-nums" style={{ fontSize: u(3.4), opacity: 0.7 }}>
                            {t('card.times', { count: app.calls })}
                        </span>
                    </div>
                ))}
            </div>
        ),
        hour: () => (
            <div className="flex h-full flex-col justify-center" style={{ padding: u(6), color: deep, gap: u(2) }}>
                <span style={{ fontSize: u(4), fontWeight: 600, opacity: 0.7 }}>{t('card.favouriteHour')}</span>
                <span className="tabular-nums" style={{ fontSize: u(square ? 20 : 26), lineHeight: 0.9, fontWeight: 700, letterSpacing: '-0.05em' }}>
                    {t('card.hour', { hour: peak })}
                </span>
                <span style={{ fontSize: u(6), fontWeight: 650, marginBottom: u(5) }}>{t(`mood.${mood}.title`)}</span>
                <HourBars hourly={stats.hourly} color={color} rest={tint(color, 18)} height={square ? 14 : 24} />
                <HourScale color={tint(color, 60, INK)} />
            </div>
        ),
    }

    function renderFace() {
        return (
            <div className="flex h-full flex-col items-center justify-center" style={{ background: tint(color, 6) }}>
                {card === 'invite' ? <InviteCrew stats={stats} size={square ? 24 : 30} /> : <ScaledBuddy stats={stats} share={square ? 44 : 62} />}
                {card === 'invite' ? (
                    <>
                        <span className="text-center text-balance" style={{ marginTop: u(5), paddingInline: u(6), fontSize: u(7.4), lineHeight: 1.05, fontWeight: 700, letterSpacing: '-0.03em', color: deep }}>
                            {t('card.recruit')}
                        </span>
                        <span dir="ltr" className="rounded-full" style={{ marginTop: u(4), paddingInline: u(4), paddingBlock: u(1.8), fontSize: u(4.4), fontWeight: 600, background: tint(color, 14), color: deep }}>
                            {stats.link}
                        </span>
                    </>
                ) : (
                    <span style={{ marginTop: u(3), fontSize: u(5.4), fontWeight: 650, color: deep, letterSpacing: '-0.02em' }}>{t(`job.${job}.title`)}</span>
                )}
            </div>
        )
    }

    return (
        <div className="absolute inset-0 flex flex-col" style={{ background: tint(color, 26), padding: u(7), gap: u(5) }}>
            <div className="min-h-0 flex-1 overflow-hidden bg-white shadow-[0_10px_30px_rgb(0_0_0/0.10)]" style={{ borderRadius: u(7) }}>
                {window[card]()}
            </div>
            <div className="flex items-end" style={{ gap: u(2), marginInlineStart: face ? u(2) : 0 }}>
                {!face && (
                    <span className="shrink-0" style={{ marginBottom: u(-1) }}>
                        <ScaledBuddy stats={stats} share={16} facing="right" />
                    </span>
                )}
                <div className="min-w-0 flex-1">
                    <Bubble color={color} tilt={card === 'portrait' ? -3 : 2}>
                        {say[card]}
                    </Bubble>
                </div>
            </div>
            <Signature link={card === 'invite' ? undefined : stats.link} />
        </div>
    )
}

function Bubble({ color, children, tilt }: { color: string; children: ReactNode; tilt: number }) {
    return (
        <div className="relative bg-white shadow-[0_6px_20px_rgb(0_0_0/0.08)]" style={{ borderRadius: u(5), padding: u(4.4), rotate: `${tilt}deg`, color: tint(color, 70, INK) }}>
            <span aria-hidden className="absolute bg-white" style={{ width: u(5), height: u(5), borderRadius: '50%', top: u(-2.2), insetInlineEnd: u(14) }} />
            <span aria-hidden className="absolute bg-white" style={{ width: u(2.4), height: u(2.4), borderRadius: '50%', top: u(-5.4), insetInlineEnd: u(19) }} />
            <p style={{ fontSize: u(4.8), lineHeight: 1.3, fontWeight: 500 }}>{children}</p>
        </div>
    )
}
