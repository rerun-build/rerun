'use client'

import { brandPalette, formatAmount, PLAN_CURRENCY, type AppPlatform, type OrganizationAppStatus, type Brand } from '@rerun/contracts'
import { Badge, GlassStatus, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { PlatformLogo } from '@/components/brand/PlatformLogo'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { ExternalLinkIcon, PencilIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { BrandAppIcon } from './AppsDevices'
import { isDone, type AppsSetupStep, type OrganizationApp } from './types'

export function useMoney() {
    const locale = useLocale()
    return (cents: number) => formatAmount(cents, PLAN_CURRENCY, locale)
}

export function PlatformLogos({ platforms, className }: { platforms: readonly AppPlatform[]; className?: string }) {
    const marks = platforms.filter((platform, index) => platform !== 'mac' || !platforms.slice(0, index).includes('ios'))
    return (
        <span className={cn('flex items-center gap-1.5 text-muted-foreground', className)}>
            {marks.map(platform => (
                <PlatformLogo key={platform} platform={platform} className="size-3.5" />
            ))}
        </span>
    )
}

const APP_TONES: Record<OrganizationAppStatus, BadgeTone> = { preparing: 'neutral', review: 'orange', live: 'green' }

function AppStatusBadge({ status }: { status: OrganizationAppStatus }) {
    const t = useTranslations('organization.apps.status')
    return (
        <Badge size="xs" tone={APP_TONES[status]}>
            {t(status)}
        </Badge>
    )
}

// `email`: the account the agency invites into its stores, named by the step that asks for it.
export function SetupStepRow({ step, email }: { step: AppsSetupStep; email: string | null }) {
    const t = useTranslations('organization.apps')
    const done = isDone(step)
    return (
        <PanelRow
            leading={<span className="flex w-5 shrink-0 justify-center">{done ? <GlassStatus size="sm" label={t('owner.done')} /> : <span className="size-4 rounded-full border border-dashed border-muted-foreground/60" />}</span>}
            actions={
                !done && (
                    <>
                        <Badge size="xs" tone={step.owner === 'you' ? 'brand' : 'neutral'}>
                            {t(`owner.${step.owner}`)}
                        </Badge>
                        {step.guideUrl && step.owner === 'you' && (
                            <Button asChild variant="ghost" size="icon-sm" aria-label={t('guide')}>
                                <a href={step.guideUrl} target="_blank" rel="noopener noreferrer">
                                    <ExternalLinkIcon />
                                </a>
                            </Button>
                        )}
                    </>
                )
            }
        >
            <span className={cn('text-sm text-pretty', done && 'text-muted-foreground')}>{t(`steps.${step.id}`, { email: email ?? '' })}</span>
        </PanelRow>
    )
}

function AppLink({ app }: { app: OrganizationApp }) {
    const t = useTranslations('organization.apps')
    if (!app.url) return null
    return (
        <Button asChild variant="outline" size="sm">
            <a href={app.url} target="_blank" rel="noopener noreferrer">
                {t(app.platform === 'ios' || app.platform === 'android' ? 'store' : 'download')}
                <ExternalLinkIcon />
            </a>
        </Button>
    )
}

export function AppRow({ app }: { app: OrganizationApp }) {
    const t = useTranslations('organization.apps')
    return (
        <PanelRow
            leading={<PlatformLogo platform={app.platform} className="size-4 shrink-0" />}
            title={
                <>
                    {t(`platforms.${app.platform}`)}
                    {app.version && <span className="ms-2 font-normal text-muted-foreground tabular-nums">{app.version}</span>}
                </>
            }
            actions={
                <>
                    <AppStatusBadge status={app.status} />
                    <AppLink app={app} />
                </>
            }
        />
    )
}

export function BrandLine({ brand, brandHref, className }: { brand: Brand; brandHref: string; className?: string }) {
    const t = useTranslations('organization.apps')
    const { light } = brandPalette(brand.color)
    return (
        <div className={cn('flex items-center gap-3', className)}>
            <BrandAppIcon brand={brand} className="size-9" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{brand.name}</p>
            <span aria-hidden className="size-4 shrink-0 rounded-full ring-1 ring-border" style={{ background: light.brand }} />
            <Button asChild variant="ghost" size="sm">
                <a href={brandHref}>
                    <PencilIcon />
                    {t('editBrand')}
                </a>
            </Button>
        </div>
    )
}

export function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
    return (
        <div className={cn('min-w-0', className)}>
            <p className="text-2xl font-medium tracking-tight tabular-nums">{value}</p>
            <p className="truncate text-xs text-muted-foreground">{label}</p>
        </div>
    )
}
