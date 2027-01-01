'use client'

import type { AccessProfile } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { XIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { ClientChips } from './ClientChips'
import { DefaultBadge } from './ProfileList'
import { ProfileMenu, type ProfileMenuActions } from './ProfileMenu'
import { ProfileSwitches } from './ProfileSwitches'
import { clientsOf, type AccessClient } from './profiles'
import type { Drafts } from './useDrafts'

type ProfilePanelProps = { profile: AccessProfile; clients: AccessClient[]; drafts: Drafts; held: WriteGuard; actions: ProfileMenuActions; onClose: () => void }

// The profile that is open: who is on it, then its switches.
export function ProfilePanel({ profile, clients, drafts, held, actions, onClose }: ProfilePanelProps) {
    const t = useTranslations('organization.access')
    return (
        <>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-2">
                    <div className="space-y-0.5">
                        <h2 className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
                            <span className="min-w-0 break-words">{profile.name}</span>
                            {profile.isDefault && <DefaultBadge />}
                        </h2>
                        <p className="text-sm text-muted-foreground">{t('applies', { count: profile.workspaceIds.length })}</p>
                    </div>
                    <ClientChips clients={clientsOf(profile, clients)} />
                </div>
                <div className="flex items-center gap-2 max-sm:w-full">
                    <Button variant="outline" onClick={held.guard(() => actions.onClients(profile))} className="max-sm:flex-1">
                        {t('chooseClients')}
                    </Button>
                    <ProfileMenu profile={profile} held={held} {...actions} />
                    <TooltipLabeled label={t('close')}>
                        <Button variant="ghost" size="icon" aria-label={t('close')} className="text-muted-foreground" onClick={onClose}>
                            <XIcon />
                        </Button>
                    </TooltipLabeled>
                </div>
            </div>
            <ProfileSwitches value={drafts.of(profile)} onChange={held.allow(features => drafts.set(profile, features))} />
        </>
    )
}
