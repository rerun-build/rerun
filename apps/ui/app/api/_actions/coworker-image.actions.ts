'use server'

import { coworkerImagesOfWorkspace } from '@rerun/cloud/organizations.server'
import type { CoworkerLook, OrganizationCoworkerImage } from '@rerun/contracts'
import { z } from 'zod'

import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { uploadCoworkerImage, wearCoworkerImage } from '@/app/api/_services/coworker-picture.service'
import { AppError, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { imageFileOf } from '@/lib/images/upload'

type LookResult = { ok: true; look: CoworkerLook | null } | ActionFailure

// The images the organization of the open workspace offers its coworkers.
export async function listCoworkerImagesAction(): Promise<OrganizationCoworkerImage[]> {
    return (await coworkerImagesOfWorkspace(await requireWorkspaceId()))?.images ?? []
}

export async function wearCoworkerImageAction(agentId: string, imageId: string | null): Promise<LookResult> {
    try {
        const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit')
        return { ok: true, look: await wearCoworkerImage(agent, z.string().min(1).max(64).nullable().parse(imageId)) }
    } catch (err) {
        return failureOf(err)
    }
}

// `image` is the file picked for this coworker alone.
export async function uploadCoworkerImageAction(agentId: string, form: FormData): Promise<LookResult> {
    try {
        const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit')
        const file = form.get('image')
        if (!(file instanceof File)) throw new AppError('chooseImage')
        return { ok: true, look: await uploadCoworkerImage(agent, await imageFileOf(file)) }
    } catch (err) {
        return failureOf(err)
    }
}
