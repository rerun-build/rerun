import { task } from '@trigger.dev/sdk/v3'

import { failTemplateInstall, runTemplateInstall, type TemplateInstallPayload } from '@/ee/services/organization-template-installs.service'

// A template of an organization, put in one of the clients picked for it. A run killed at `maxDuration`
// never reaches `onFailure`: the console then reads an install left without news as stopped.
export const organizationTemplateInstallTask = task({
    id: 'organization-template-install',
    queue: { name: 'organization-template-install', concurrencyLimit: 10 },
    maxDuration: 900,
    retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 10_000, maxTimeoutInMs: 60_000 },
    run: (payload: TemplateInstallPayload) => runTemplateInstall(payload),
    onFailure: ({ payload }: { payload: TemplateInstallPayload }) => failTemplateInstall(payload),
})
