'use server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { saveAddon } from '@/app/api/_services/addon-changes.service'
import { readAddons, readMachineAddons, readSlackChannels, readTeamsChannels } from '@/app/api/_services/addons.service'
import type { AddonPlace, AddonView } from '@/components/addons/addon'
import { addonSaveSchema, type AddonSave } from '@/lib/addons/saves'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'

type Result<T> = { ok: true; value: T } | ActionFailure

async function attempt<T>(body: () => Promise<T>): Promise<Result<T>> {
    try {
        await requireWorkspaceContext()
        return { ok: true, value: await body() }
    } catch (err) {
        return failureOf(err)
    }
}

export async function readAddonsAction(): Promise<Result<AddonView[]>> {
    return attempt(readAddons)
}

// Meetings and X, read on the workspace's machine: asked beside the rest, which does not wait for it.
export async function readMachineAddonsAction(): Promise<Result<AddonView[]>> {
    return attempt(readMachineAddons)
}

export async function readSlackChannelsAction(): Promise<Result<AddonPlace[]>> {
    return attempt(readSlackChannels)
}

export async function readTeamsChannelsAction(): Promise<Result<AddonPlace[]>> {
    return attempt(readTeamsChannels)
}

export async function saveAddonAction(save: AddonSave): Promise<Result<null>> {
    return attempt(async () => {
        await saveAddon(addonSaveSchema.parse(save))
        return null
    })
}
