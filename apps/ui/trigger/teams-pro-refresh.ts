import { task } from '@trigger.dev/sdk/v3'
import { buddyIconPng } from '@/lib/apps/slack/icon'
import { republishCoworker, type TeamsRefreshPayload } from '@/lib/apps/teams/refresh'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { teamsQueue } from './teams-pro'

// The size Teams takes for an app's colour icon.
const ICON_SIZE = 192

export const teamsRefreshTask = task({
    id: 'teams-pro-refresh',
    queue: teamsQueue,
    maxDuration: 120,
    retry: { maxAttempts: 4, factor: 2, minTimeoutInMs: 5_000, maxTimeoutInMs: 60_000 },
    run: async (payload: TeamsRefreshPayload) => {
        const published = await republishCoworker(createServiceRoleClient(), payload, async (agentId, look) => new Uint8Array(await buddyIconPng(agentId, look, ICON_SIZE)))
        return { published }
    },
})
