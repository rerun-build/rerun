import { task } from '@trigger.dev/sdk/v3'

import { runWorkspaceSetup, type WorkspaceSetupPayload } from '@/ee/lib/organization-api/setup'

// The Boxes and coworkers an organization asked for when it created a workspace through its API. A
// step already done is skipped when the task runs again, so a retry never makes a Box twice.
export const organizationWorkspaceSetupTask = task({
    id: 'organization-workspace-setup',
    maxDuration: 900,
    retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 10_000, maxTimeoutInMs: 60_000 },
    run: (payload: WorkspaceSetupPayload) => runWorkspaceSetup(payload),
})
