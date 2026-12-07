import { agentKindPolicy, type CoworkerImageRef, type CoworkerLook } from '@rerun/contracts'

import type { AccessedAgent } from '@/app/api/_auth/access'
import { readAgentLook, setAgentPicture } from '@/app/api/_services/agent.service'
import { coworkerImagesOfWorkspace, hostCoworkerImage, type ImageFile } from '@/ee/services/organization-coworker-images.service'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// The picture of a coworker of a white label workspace: an image of its organization's library, the
// one uploaded for it, or null for its initials. The Chief of Staff's is its agency's to set.
async function libraryOf(agent: AccessedAgent) {
    if (agentKindPolicy(agent.kind).look !== 'buddy') throw new AppError('coworkerImagesWhiteLabelOnly')
    const library = await coworkerImagesOfWorkspace(agent.workspace_id)
    if (!library) throw new AppError('coworkerImagesWhiteLabelOnly')
    return library
}

export async function wearCoworkerImage(agent: AccessedAgent, imageId: string | null): Promise<CoworkerLook | null> {
    const { images } = await libraryOf(agent)
    const upload = (await readAgentLook(agent.id))?.upload
    const chosen = imageId === null ? null : imageId === upload?.id ? upload : images.find(image => image.id === imageId)
    if (chosen === undefined) throw new AppError('coworkerImageNotFound')
    await setAgentPicture(agent.id, { image: chosen && { id: chosen.id, url: chosen.url } })
    return readAgentLook(agent.id)
}

export async function uploadCoworkerImage(agent: AccessedAgent, file: ImageFile): Promise<CoworkerLook | null> {
    const { organizationId } = await libraryOf(agent)
    const url = await hostCoworkerImage(createServiceRoleClient(), organizationId, `agents/${agent.id}`, file)
    const image: CoworkerImageRef = { id: `upload-${agent.id}-${Date.now().toString(36)}`.slice(0, 64), url }
    await setAgentPicture(agent.id, { image, upload: image })
    return readAgentLook(agent.id)
}

// An image of the library a coworker of this workspace may wear, checked before anything is changed.
export async function libraryImageOf(workspaceId: number, imageId: string): Promise<CoworkerImageRef> {
    const library = await coworkerImagesOfWorkspace(workspaceId)
    if (!library) throw new AppError('coworkerImagesWhiteLabelOnly')
    const image = library.images.find(candidate => candidate.id === imageId)
    if (!image) throw new AppError('coworkerImageNotFound')
    return { id: image.id, url: image.url }
}
