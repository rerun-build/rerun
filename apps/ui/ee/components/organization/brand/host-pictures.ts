import { uploadOrganizationCoworkerImageAction } from '@/ee/actions/organization.actions'
import type { OrganizationImageFolder } from '@/ee/services/organization-coworker-images.service'

import type { BrandFields } from '../types'
import type { BrandPicturesDraft, CoworkerImagesDraft } from './draft-pictures'

// The pictures of a save, each hosted in its own call before the save names them by their address.
type HostedImages = { library: { id: string; name: string; url?: string }[]; chiefOfStaff: string | null }

async function hostImage(folder: OrganizationImageFolder, file: File) {
    const form = new FormData()
    form.append('folder', folder)
    form.append('image', file)
    return uploadOrganizationCoworkerImageAction(form)
}

export async function hostImages({ library, chiefOfStaff }: CoworkerImagesDraft) {
    const hosted: HostedImages = { library: [], chiefOfStaff: chiefOfStaff === 'initials' ? 'initials' : null }
    for (const { id, name, file } of library) {
        if (!file) {
            hosted.library.push({ id, name })
            continue
        }
        const result = await hostImage('library', file)
        if (!result.ok) return result
        hosted.library.push({ id, name, url: result.url })
    }
    if (chiefOfStaff instanceof File) {
        const result = await hostImage('chief-of-staff', chiefOfStaff)
        if (!result.ok) return result
        hosted.chiefOfStaff = result.url
    }
    return { ok: true as const, ...hosted }
}

// The full logo and the sign-in picture, each new file hosted: the save then names addresses only.
export async function hostPictures({ wordmarkLight, wordmarkDark, signInPanel, signInImage }: BrandPicturesDraft) {
    const hosted: Record<string, string> = { signInPanel }
    const pictures = [['wordmarkLight', 'wordmark', wordmarkLight], ['wordmarkDark', 'wordmark', wordmarkDark], ['signInImage', 'sign-in', signInImage]] as const
    for (const [key, folder, picture] of pictures) {
        if (!(picture instanceof File)) {
            hosted[key] = picture ?? ''
            continue
        }
        const result = await hostImage(folder, picture)
        if (!result.ok) return result
        hosted[key] = result.url
    }
    return { ok: true as const, hosted }
}

export function formOf(fields: BrandFields, icon: File | 'removed' | null, images: HostedImages | null, pictures: Record<string, string> | null): FormData {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    if (icon === 'removed') form.append('iconRemoved', 'true')
    else if (icon) form.append('icon', icon)
    if (images) {
        form.append('coworkerImages', JSON.stringify(images.library))
        if (images.chiefOfStaff) form.append('chiefOfStaffImage', images.chiefOfStaff)
    }
    for (const [key, value] of Object.entries(pictures ?? {})) form.append(key, value)
    return form
}
