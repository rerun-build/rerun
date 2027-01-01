'use client'

import { coworkerDomainOffer } from '@rerun/cloud/billing'
import { isWhiteLabel } from '@rerun/contracts'
import { useIsMobile } from '@rerun/ui/primitives'
import { useState } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useCan } from '@/hooks/useCan'
import { RefusalError } from '@/hooks/useErrorText'
import { useSettingsStore } from '@/stores/settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

import { AddonActionsProvider } from './addon-actions'
import { AddonsPage } from './AddonsPage'
import { AddonStep, type AddonStepOpen } from './AddonSteps'
import { TeamsAddon } from './TeamsAddon'
import { useAddonChannels, useAddons } from './useAddons'

// Under this width the list of add-ons has no room beside the one being set.
const COMPACT = '(max-width: 1023.98px)'

// Whether the workspace may put its addresses on a domain of its own, from here. An organization's
// workspace is on the domain its organization set, in its console.
function useOwnDomain(): boolean {
    const { workspace } = useSession()
    const whiteLabel = isWhiteLabel(useBrand())
    const allowed = useCan('workspace.settings')
    return allowed && !!workspace && !whiteLabel && coworkerDomainOffer(workspace) !== 'none'
}

/** Settings › Add-ons on the hub: the add-ons, and the screens one of them opens. */
export function AddonsSettings() {
    const { addons, refusal, reload, onChange } = useAddons()
    const open = useSettingsStore(s => s.landing.addon ?? null)
    const setAddon = useSettingsStore(s => s.setAddon)
    const compact = useIsMobile(COMPACT)
    const ownDomain = useOwnDomain()
    const [step, setStep] = useState<AddonStepOpen | null>(null)

    const shown = open ?? (compact ? null : addons?.[0]?.slug)
    useAddonChannels(shown)

    if (!addons) return refusal ? <ReadError error={new RefusalError(refusal)} onRetry={reload} className="mx-4 mt-2" /> : <AddonsSkeleton compact={compact} />

    const closeStep = () => {
        setStep(null)
        // The screens of a number and of an address save on their own: the page reads what they left.
        reload()
    }
    const leaveStep = () => {
        closeStep()
        if (compact) setAddon(null)
    }

    return (
        <AddonActionsProvider openNumber={(accountId, screen) => setStep({ kind: screen, accountId })} openCoworker={coworkerId => setStep({ kind: 'mail', coworkerId })} openDomain={ownDomain ? () => setStep({ kind: 'domain' }) : undefined}>
            {step ? <AddonStep step={step} addons={addons} onBack={closeStep} onLeave={leaveStep} /> : <AddonsPage addons={addons} open={open} onOpen={setAddon} onChange={onChange} compact={compact} renderDetail={addon => addon.slug === 'teams' && <TeamsAddon addon={addon} onChange={onChange} />} />}
        </AddonActionsProvider>
    )
}

function AddonsSkeleton({ compact }: { compact: boolean }) {
    if (compact)
        return (
            <div className="flex flex-col gap-px overflow-hidden rounded-xl px-4 pt-2">
                {Array.from({ length: 7 }, (_, row) => (
                    <Skeleton key={row} className="h-16 rounded-none" />
                ))}
            </div>
        )
    return (
        <div className="flex items-start gap-6 px-4 pt-2 pb-8">
            <div className="flex w-56 shrink-0 flex-col gap-0.5">
                {Array.from({ length: 7 }, (_, row) => (
                    <Skeleton key={row} className="h-12 rounded-lg" />
                ))}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-6">
                <Skeleton className="h-10 w-48" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-52 rounded-xl" />
            </div>
        </div>
    )
}
