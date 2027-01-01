'use client'

import { WORKSPACE_FEATURES, type AccessProfile, type WorkspaceFeatures } from '@rerun/contracts'
import { GLIDE, TRANSITION } from '@rerun/ui/motion'
import { Badge, Glide } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ClientChips } from './ClientChips'
import { CrewTile } from './crew'
import { isOn } from './features'
import { clientsOf, type AccessClient } from './profiles'
import type { Drafts } from './useDrafts'

const PARTS_NAMED = 3

export function DefaultBadge() {
    const t = useTranslations('organization.access')
    return (
        <Badge size="xs" tone="neutral" glow={false}>
            {t('default')}
        </Badge>
    )
}

// What a profile leaves out, or what it lets in when that is shorter to say. Credits only show here once they are off:
// a client that only chats has them too.
function useSummary() {
    const t = useTranslations('organization.access')
    return (features: WorkspaceFeatures) => {
        const off = WORKSPACE_FEATURES.filter(feature => !isOn(features, feature))
        const on = WORKSPACE_FEATURES.filter(feature => feature !== 'credits' && isOn(features, feature))
        if (off.length === 0) return t('summary.allOn')
        if (on.length === 0) return t('summary.chatOnly')
        const shorter = off.length <= on.length ? 'off' : 'on'
        const parts = shorter === 'off' ? off : on
        const names = parts.slice(0, PARTS_NAMED).map(feature => t(`features.${feature}.label`))
        return t(`summary.${shorter}`, { names: names.join(' · '), more: parts.length - names.length })
    }
}

// `list`: none is open and each says who is on it. Beside the open one they narrow to a `column`, or to a `row` of tiles
// above it where there is no room for two.
type ListLayout = 'list' | 'column' | 'row'

type ProfileListProps = { profiles: AccessProfile[]; clients: AccessClient[]; drafts: Drafts; openId?: string; layout: ListLayout; onPick: (id: string) => void }

export function ProfileList({ profiles, clients, drafts, openId, layout, onPick }: ProfileListProps) {
    const t = useTranslations('organization.access')
    const summary = useSummary()
    const wide = layout === 'list'
    return (
        <motion.div
            layout
            transition={TRANSITION.base}
            role="tablist"
            aria-label={t('title')}
            aria-orientation={layout === 'row' ? 'horizontal' : 'vertical'}
            className={cn('relative grid gap-1 rounded-2xl bg-muted/60 p-1.5', layout === 'row' ? 'grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))]' : 'grid-cols-[minmax(0,1fr)]')}
        >
            <Glide className="bg-accent" />
            {profiles.map(profile => {
                const open = profile.id === openId
                const features = drafts.of(profile)
                const count = <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t('clientCount', { count: profile.workspaceIds.length })}</span>
                return (
                    <motion.button
                        key={profile.id}
                        layout
                        transition={TRANSITION.base}
                        type="button"
                        role="tab"
                        aria-selected={open}
                        data-glide-row={open ? undefined : ''}
                        onClick={() => onPick(profile.id)}
                        className="relative flex min-w-0 items-center gap-3 rounded-xl p-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {open && <motion.span layoutId={`access-open-${layout}`} transition={GLIDE} aria-hidden className="absolute inset-0 rounded-xl bg-popover shadow-sm ring-1 ring-foreground/10" />}
                        <motion.span layout="position" transition={TRANSITION.base} className="relative">
                            <CrewTile features={features} />
                        </motion.span>
                        <motion.span layout="position" transition={TRANSITION.base} className="relative flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="flex min-w-0 items-center gap-2">
                                <span className="truncate text-sm font-medium">{profile.name}</span>
                                {profile.isDefault && <DefaultBadge />}
                                {wide && count}
                            </span>
                            {!wide && count}
                            <span className={cn('text-xs text-muted-foreground', wide ? 'line-clamp-2' : 'truncate max-sm:hidden')}>{summary(features)}</span>
                            {wide && profile.workspaceIds.length > 0 && (
                                <span className="mt-1.5">
                                    <ClientChips clients={clientsOf(profile, clients)} />
                                </span>
                            )}
                        </motion.span>
                        {wide && <ChevronRightIcon className="relative size-4 shrink-0 text-muted-foreground rtl:rotate-180" />}
                    </motion.button>
                )
            })}
        </motion.div>
    )
}
