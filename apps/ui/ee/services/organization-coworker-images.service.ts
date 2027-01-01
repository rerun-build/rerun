import type { SupabaseClient } from '@supabase/supabase-js'
import { COWORKER_IMAGE_LIMIT, isRasterImage, parseCoworkerImageLibrary, type OrganizationCoworkerImage } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { BRAND_IMAGE_ACCEPT } from '@/ee/components/organization/input'
import { AppError } from '@/lib/i18n/action-error'
import { safeSharp } from '@/lib/images/safe-sharp'
import { uploadPublicImage, type ImageFile } from '@/lib/images/upload'
import { rasterizeVectorLogo } from '@/lib/workspace/fetch-logo'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

const BUCKET = 'coworker-images'
// Three times the largest portrait, the coworker's card.
const SIDE = 256

// Where a page of the console puts a picture before the save that names it.
export const ORGANIZATION_IMAGE_FOLDERS = ['library', 'chief-of-staff', 'wordmark', 'sign-in', 'expert-cover', 'expert-work'] as const
export type OrganizationImageFolder = (typeof ORGANIZATION_IMAGE_FOLDERS)[number]

// The longest side a brand picture keeps, whole: a full logo is a line, the sign-in picture half of a
// large screen at twice its density.
const BRAND_PICTURE_SIDE: Partial<Record<OrganizationImageFolder, number>> = { wordmark: 1600, 'sign-in': 2400, 'expert-cover': 2400, 'expert-work': 1600 }

// A picture hosted for this organization in that folder, and nothing else: what a save may name.
export function isHostedOrganizationImage(supabase: Client, organizationId: string, folder: OrganizationImageFolder, url: string): boolean {
    // Storage drops a trailing slash from a path: the prefix is read off a file of the folder.
    const prefix = supabase.storage.from(BUCKET).getPublicUrl(`${organizationId}/${folder}/x.webp`).data.publicUrl.slice(0, -'x.webp'.length)
    const rest = url.startsWith(prefix) ? url.slice(prefix.length) : ''
    return /^[\w-]+\.webp$/.test(rest)
}

// Cut to its centred square and stored in the organization's folder of the public bucket.
export async function hostCoworkerImage(supabase: Client, organizationId: string, folder: string, image: ImageFile): Promise<string> {
    checkFile(image, BRAND_IMAGE_ACCEPT)
    await checkImage(image.bytes)
    return uploadPublicImage(supabase, image.bytes, BUCKET, `${organizationId}/${folder}`, { maxSize: SIDE, crop: 'square' })
}

// A picture of the Brand page: a coworker's, cut to its square, or a brand picture kept whole.
export async function hostOrganizationImage(supabase: Client, organizationId: string, folder: OrganizationImageFolder, image: ImageFile): Promise<string> {
    const side = BRAND_PICTURE_SIDE[folder]
    if (!side) return hostCoworkerImage(supabase, organizationId, folder, image)
    const isLogo = folder === 'wordmark'
    checkFile(image, isLogo ? LOGO_ACCEPT : BRAND_IMAGE_ACCEPT)
    const bytes = isLogo ? await rasterizeVectorLogo(image.bytes, side) : image.bytes
    await checkImage(bytes)
    return uploadPublicImage(supabase, bytes, BUCKET, `${organizationId}/${folder}`, { maxSize: side })
}

function checkFile({ bytes, type }: ImageFile, accept: string): void {
    if (!accept.split(',').includes(type)) throw new AppError('chooseImage')
    if (bytes.byteLength > LOGO_MAX_BYTES) throw new AppError('imageTooLarge', { max: LOGO_MAX_BYTES / (1024 * 1024) })
}

async function checkImage(bytes: Uint8Array): Promise<void> {
    if (!isRasterImage(bytes)) throw new AppError('imageUnreadable')
    const read = await safeSharp(Buffer.from(bytes))
        .then(image => image.metadata())
        .catch(() => null)
    if (!read?.width || !read.height || !['png', 'jpeg', 'webp'].includes(read.format ?? '')) throw new AppError('imageUnreadable')
}

export async function readCoworkerImageLibrary(supabase: Client, organizationId: string): Promise<OrganizationCoworkerImage[]> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['coworker_images'] as const, { id: organizationId })
    if (error) throw new Error(`Could not read the coworker images of organization ${organizationId}: ${error.message}`)
    return parseCoworkerImageLibrary(data?.coworker_images)
}

export async function writeCoworkerImageLibrary(supabase: Client, organizationId: string, images: OrganizationCoworkerImage[]): Promise<void> {
    if (images.length > COWORKER_IMAGE_LIMIT) throw new AppError('coworkerImageLimit', { max: COWORKER_IMAGE_LIMIT })
    const { error } = await supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ coworker_images: images }).eq('id', organizationId)
    if (error) throw new Error(error.message)
}

// The organization a workspace belongs to and the library its coworkers pick from; null for a
// workspace that answers to Rerun itself.
export async function coworkerImagesOfWorkspace(workspaceId: number): Promise<{ organizationId: string; images: OrganizationCoworkerImage[] } | null> {
    const supabase = createServiceRoleClient()
    const { data, error } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: workspaceId })
    if (error) throw new Error(`Could not read the organization of workspace ${workspaceId}: ${error.message}`)
    if (!data?.organization_id) return null
    return { organizationId: data.organization_id, images: await readCoworkerImageLibrary(supabase, data.organization_id) }
}
