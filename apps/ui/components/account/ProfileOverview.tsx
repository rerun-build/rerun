'use client'

import { formatDate } from '@rerun/i18n/format'
import { CardAvatar } from '@rerun/ui/chat'
import { CoworkerFace } from '@rerun/ui/inbox'
import { Appear } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { ActivityGraph } from '@/components/account/ActivityGraph'
import { YearCard, type CardPerson } from '@/components/account/YearCard'
import { RewindBanner } from '@/components/rewind/RewindBanner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import type { AccountCrewMember, AccountYearView } from '@/lib/account/year'
import { CameraIcon, PencilIcon } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'
import { useRewindStore } from '@/stores/rewind.store'

const STAGGER = 0.05

async function readYear(): Promise<AccountYearView> {
    const res = await fetch('/api/account/year')
    if (!res.ok) throw new Error(`the year answered ${res.status}`)
    return res.json()
}

function BlockTitle({ title, detail }: { title: string; detail?: string }) {
    return (
        <div className="mb-3 min-w-0">
            <h3 className="text-sm font-medium text-foreground">{title}</h3>
            {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
        </div>
    )
}

function Identity({ person, email, memberSince, onEdit }: { person: CardPerson; email: string | null; memberSince: string | null; onEdit: () => void }) {
    const t = useTranslations('account.overview')
    const locale = useLocale()
    const since = memberSince ? t('memberSince', { date: formatDate(memberSince, locale, { day: 'numeric', month: 'long', year: 'numeric' }) }) : null
    const line = [email, since].filter(Boolean).join(' · ')
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <button type="button" onClick={onEdit} aria-label={t('changePhoto')} className="group/avatar relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <CardAvatar src={person.avatarUrl} name={person.name} className="size-16 rounded-full text-lg" />
                <span className="absolute -end-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm ring-1 ring-border transition-colors duration-(--motion-fast) ease-standard group-hover/avatar:text-foreground">
                    <CameraIcon className="size-3.5" />
                </span>
            </button>
            <div className="min-w-[min(100%,14rem)] flex-1">
                <p className="truncate text-lg font-semibold tracking-tight text-foreground">{person.name}</p>
                {line && <p className="text-sm break-words text-muted-foreground">{line}</p>}
            </div>
            <Button variant="outline" size="sm" onClick={onEdit} className="ms-auto">
                <PencilIcon className="size-3.5" />
                {t('edit')}
            </Button>
        </div>
    )
}

function Crew({ crew }: { crew: AccountCrewMember[] }) {
    const t = useTranslations('account.overview.crew')
    const busiest = Math.max(1, ...crew.map(member => member.runs))
    return (
        <div className="grid gap-2 @xl:grid-cols-2">
            {crew.map(member => (
                <div key={member.id} className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
                    <CoworkerFace agentId={member.id} size={36} />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{member.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{t('runs', { count: member.runs })}</p>
                        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/8">
                            <span className="block h-full rounded-full bg-brand" style={{ width: `${(member.runs / busiest) * 100}%` }} />
                        </span>
                    </div>
                </div>
            ))}
        </div>
    )
}

function Rise({ index, children }: { index: number; children: ReactNode }) {
    return (
        <Appear preset="rise" delay={index * STAGGER} className="min-w-0">
            {children}
        </Appear>
    )
}

// The person's year at the top of Profile: the Rewind while it can be watched, the card of the year
// ready to post, the year day by day and the coworkers who did the most. Their photo and name, the
// ways to sign in and closing the account follow, on the page below.
export function ProfileOverview({ person, email, memberSince, onEdit }: { person: CardPerson; email: string | null; memberSince: string | null; onEdit: () => void }) {
    const t = useTranslations('account.overview')
    const { data, loading } = useActionRead('account-year', readYear)
    const rewindYear = useRewindStore(s => s.year)
    const openBilling = useBillingStore(s => s.openBilling)
    const year = data?.year ?? null
    const label = rewindYear?.year ?? new Date().getFullYear()

    return (
        <div className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 p-4">
            <Identity person={person} email={email} memberSince={memberSince} onEdit={onEdit} />
            {rewindYear && (
                <Rise index={0}>
                    <RewindBanner />
                </Rise>
            )}
            {loading && !data && <Skeleton className="aspect-[1200/630] w-full rounded-xl @3xl:w-[calc(100%-20.5rem)]" />}
            {year && (
                <>
                    <Rise index={1}>
                        <YearCard person={person} year={year} label={label} topPercent={rewindYear?.topPercent ?? null} referral={data?.referral ?? null} onReferrals={() => openBilling('referrals', 'profile')} />
                    </Rise>
                    <Rise index={2}>
                        <BlockTitle
                            title={t('graph.title', { count: year.runs })}
                            detail={t('graph.detail', { days: year.activeDays, streak: year.currentStreak, record: year.longestStreak })}
                        />
                        <ActivityGraph days={year.days} />
                    </Rise>
                    {year.crew.length > 0 && (
                        <Rise index={3}>
                            <BlockTitle title={t('crew.title')} detail={t('crew.detail')} />
                            <Crew crew={year.crew} />
                        </Rise>
                    )}
                </>
            )}
        </div>
    )
}
