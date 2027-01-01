'use client'

import type { AiProfile, OpenRouterModel, OrganizationModelKey } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { Badge, RadioDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { PencilIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useHeldBy } from '../frame/WriteGuard'
import type { WriteBlock } from '../types'
import { LevelChips, PayersLine } from './ProfileParts'

type AiProfileListProps = {
    profiles: AiProfile[]
    keys: OrganizationModelKey[]
    openRouterModels: OpenRouterModel[]
    // The profile picked, null for a client on none of them.
    value: string | null
    block?: WriteBlock | null
    // The organization cannot buy credits yet: a level they pay for does not run.
    creditsLocked?: boolean
    onChange: (profile: AiProfile) => void
    // Without it, the profiles are picked here and changed elsewhere.
    onEdit?: (profile: AiProfile) => void
}

// The AI profiles of the organization, one to pick for a client.
export function AiProfileList({ profiles, keys, openRouterModels, value, block = null, creditsLocked = false, onChange, onEdit }: AiProfileListProps) {
    const t = useTranslations('organization.models.profiles')
    const picked = profiles.find(profile => profile.id === value)
    return (
        <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label={t('title')} className="flex flex-col gap-3">
                {profiles.map(profile => (
                    <ProfileCard key={profile.id} profile={profile} checked={profile.id === value} keys={keys} openRouterModels={openRouterModels} block={block} onPick={() => onChange(profile)} onEdit={onEdit && (() => onEdit(profile))} />
                ))}
            </div>
            {creditsLocked && picked?.levels.some(level => level.keyId === null) && (
                <p role="status" className="flex items-start gap-2 text-xs text-pretty text-warning">
                    <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
                    {t('creditsLocked')}
                </p>
            )}
        </div>
    )
}

type ProfileCardProps = { profile: AiProfile; checked: boolean; keys: OrganizationModelKey[]; openRouterModels: OpenRouterModel[]; block: WriteBlock | null; onPick: () => void; onEdit?: () => void }

// The button that picks the card lies over it, so its pencil is never a button inside another.
function ProfileCard({ profile, checked, keys, openRouterModels, block, onPick, onEdit }: ProfileCardProps) {
    const t = useTranslations('organization.models.profiles')
    const { guard } = useHeldBy(block)
    return (
        <div className={cn('relative flex items-start gap-3 rounded-xl p-4 ring-1 transition-[opacity,filter,background-color] duration-(--motion-fast) ease-standard', checked ? 'bg-background shadow-sm ring-border' : 'bg-muted/40 ring-border/70 hover:bg-muted/70 [&:not(:hover):not(:focus-within)]:opacity-60 [&:not(:hover):not(:focus-within)]:grayscale')}>
            {checked && <BorderBeam animated pattern="arcs" tone="white" glow width={1} duration={7} />}
            <button type="button" role="radio" aria-checked={checked} aria-label={profile.name} onClick={guard(onPick)} className="absolute inset-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" />
            <div className="pointer-events-none min-w-0 flex-1">
                <p className="mb-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 truncate text-sm font-medium">{profile.name}</span>
                    {profile.isDefault && <DefaultBadge />}
                </p>
                <PayersLine levels={profile.levels} keys={keys} />
                <LevelChips levels={profile.levels} keys={keys} openRouterModels={openRouterModels} />
            </div>
            <div className="pointer-events-none relative -me-1 -mt-1 flex shrink-0 items-center gap-1">
                {onEdit && (
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('edit', { name: profile.name })} className="pointer-events-auto text-muted-foreground" onClick={guard(onEdit)}>
                        <PencilIcon />
                    </Button>
                )}
                <span className="flex size-7 items-center justify-center">
                    <RadioDot on={checked} />
                </span>
            </div>
        </div>
    )
}

export function DefaultBadge() {
    const t = useTranslations('organization.models.profiles')
    return (
        <Badge size="xs" tone="neutral" glow={false}>
            {t('default')}
        </Badge>
    )
}
