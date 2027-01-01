import { bannerUrl } from '@rerun/ui/banners'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import type { SetupStepId } from '@/ee/lib/organizations/setup'
import { BadgeCheck } from '@/lib/icons'

import { Browser } from '../Browser'
import { SquareLogo } from '../SquareLogo'
import type { OrganizationIdentity } from '../types'
import { Buddies } from './Buddies'

const SWATCHES = ['var(--brand)', '#0f4c81', '#e2e8f0', '#0f172a']

export function StepPicture({ step, organization, coverUrl }: { step: SetupStepId; organization: OrganizationIdentity; coverUrl: string }) {
    if (step === 'client') return <Buddies />
    if (step === 'expert') return <ProfilePicture organization={organization} coverUrl={coverUrl} />
    if (step === 'brand')
        return (
            <span aria-hidden className="flex flex-col items-center gap-3">
                <SquareLogo name={organization.name} iconUrl={organization.iconUrl} className="size-14 rounded-2xl text-xl shadow-md ring-1 ring-black/5" />
                <span className="flex gap-1.5">
                    {SWATCHES.map(color => (
                        <span key={color} className="size-4 rounded-full ring-1 ring-black/10" style={{ background: color }} />
                    ))}
                </span>
            </span>
        )
    return (
        <Browser address="app.yourbrand.com" className="mt-6 w-44 shadow-sm">
            <span aria-hidden className="flex flex-col gap-1.5 p-3">
                <span className="h-1.5 w-1/2 rounded-full bg-muted" />
                <span className="h-5 rounded-md bg-muted" />
            </span>
        </Browser>
    )
}

function ProfilePicture({ organization, coverUrl }: { organization: OrganizationIdentity; coverUrl: string }) {
    const t = useTranslations('organization.expert.badge')
    return (
        <span aria-hidden className="mt-4 w-44 overflow-hidden rounded-xl bg-background shadow-sm ring-1 ring-border">
            <img src={coverUrl || bannerUrl('violet-glossy-bloom.webp')} alt="" className="h-10 w-full object-cover" />
            <span className="flex items-end gap-2 px-3 pb-3">
                <SquareLogo name={organization.name} iconUrl={organization.iconUrl} className="relative -mt-4 size-9 rounded-lg ring-2 ring-background" />
                <Badge size="sm" leading={<BadgeCheck className="size-3" />} className="mb-0.5 min-w-0">
                    {t('name')}
                </Badge>
            </span>
        </span>
    )
}
