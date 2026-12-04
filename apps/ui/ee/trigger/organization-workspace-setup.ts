import { task } from '@trigger.dev/sdk/v3'

import { failWorkspaceSetup, runWorkspaceSetup, type WorkspaceSetupPayload } from '@/ee/lib/organization-api/setup'

// The Boxes and coworkers an organization asked for when it created a workspace through its API. When
// the task runs again, a step already done is skipped and one stopped halfway only makes what is
// missing. Past its last attempt the setup ends failed. A run killed at `maxDuration` never reaches
// `onFailure`: the API then reads a setup left without news as failed (SETUP_STALE_AFTER_MS).
export const organizationWorkspaceSetupTask = task({
    id: 'organization-workspace-setup',
    maxDuration: 900,
    retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 10_000, maxTimeoutInMs: 60_000 },
    run: (payload: WorkspaceSetupPayload) => runWorkspaceSetup(payload),
    onFailure: ({ payload }: { payload: WorkspaceSetupPayload }) => failWorkspaceSetup(payload),
})
