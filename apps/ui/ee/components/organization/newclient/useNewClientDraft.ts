'use client'

import type { WorkspaceRegion } from '@rerun/cloud/engines'
import type { AiDataSettings, AiProfile } from '@rerun/contracts'
import { useTimeZone } from '@rerun/ui/new-agent'
import { useState } from 'react'

import type { NewClient } from '@/ee/lib/organizations/new-client'

import { closestRegion } from '../RegionField'
import { FIRST_INVITE, type ClientDraft } from './draft'

const invitesOf = (client: NewClient | null) => (client?.invites.length ? client.invites.map((invite, index) => ({ id: index + 1, ...invite })) : [FIRST_INVITE])

type DraftSources = { waiting: NewClient | null; regions: WorkspaceRegion[]; aiData: AiDataSettings; profiles: AiProfile[]; picksProfile: boolean }

// The client being filled in, taken up where it was left when it waits for its card. A region nobody
// picked is the closest to the person.
export function useNewClientDraft({ waiting, regions, aiData, profiles, picksProfile }: DraftSources) {
    const timeZone = useTimeZone()
    const [typed, setTyped] = useState<ClientDraft>(() => ({
        name: waiting?.name ?? '',
        logo: waiting?.iconUrl ? { url: waiting.iconUrl, file: null } : null,
        invites: invitesOf(waiting),
        region: waiting?.region ?? null,
        aiRegion: waiting?.aiData?.region ?? aiData.region,
        aiProfileId: waiting?.aiProfileId ?? null,
        credits: 0,
    }))
    const draft: ClientDraft = {
        ...typed,
        region: regions.some(region => region.id === typed.region && region.available) ? typed.region : closestRegion(regions, timeZone),
        aiProfileId: picksProfile && profiles.some(profile => profile.id === typed.aiProfileId) ? typed.aiProfileId : null,
    }
    return { draft, change: (change: Partial<ClientDraft>) => setTyped(current => ({ ...current, ...change })) }
}
