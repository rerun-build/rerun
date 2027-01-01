import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { COWORKER_IMAGE_LIMIT, normalizeHex, parseCoworkerImageLibrary, SIGN_IN_PANEL_KINDS, type OrganizationCoworkerImage, type SignInPanel } from '@rerun/contracts'
import { z } from 'zod'

import type { Database } from '@/app/api/database.types'
import { BRAND_ICON_MIN, brandProblems } from '@/ee/components/organization/input'
import type { BrandFields } from '@/ee/components/organization/types'
import { forgetOrganizationBrands } from '@/ee/services/organization-brand.service'
import { readOrganization, type OrganizationContext, type OrganizationRow } from '@/ee/services/organization-context.service'
import { isHostedOrganizationImage, type OrganizationImageFolder } from '@/ee/services/organization-coworker-images.service'
import { AppError } from '@/lib/i18n/action-error'
import { randomUuid } from '@/lib/random-uuid'
import { safeSharp } from '@/lib/images/safe-sharp'
import { rasterizeVectorLogo } from '@/lib/workspace/fetch-logo'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

const ICON_BUCKET = 'organization-icons'
const IMMUTABLE_CACHE_CONTROL = '31536000'

const signInPanelKindSchema = z.enum(SIGN_IN_PANEL_KINDS)

// `signInImageUrl` is kept whichever panel is picked, so going back to the picture finds it.
export type BrandPictures = { wordmarkLight: string | null; wordmarkDark: string | null; signInPanel: SignInPanel['kind']; signInImageUrl: string | null }

export type OrganizationBrandSettings = { fields: BrandFields; iconUrl: string | null; coworkerImages: OrganizationCoworkerImage[]; chiefOfStaffImageUrl: string | null; pictures: BrandPictures; passwordSignIn: boolean }

export function brandSettingsOf(organization: OrganizationRow): OrganizationBrandSettings {
    return {
        fields: {
            name: organization.name,
            color: organization.color ?? '',
            supportEmail: organization.support_email ?? '',
            docsUrl: organization.docs_url ?? '',
            termsUrl: organization.terms_url ?? '',
            privacyUrl: organization.privacy_url ?? '',
            billingUrl: organization.billing_url ?? '',
        },
        iconUrl: organization.icon_url,
        coworkerImages: parseCoworkerImageLibrary(organization.coworker_images),
        chiefOfStaffImageUrl: organization.chief_of_staff_image_url,
        pictures: {
            wordmarkLight: organization.wordmark_light_url,
            wordmarkDark: organization.wordmark_dark_url,
            signInPanel: signInPanelKindSchema.catch('none').parse(organization.sign_in_panel),
            signInImageUrl: organization.sign_in_image_url,
        },
        passwordSignIn: organization.password_sign_in,
    }
}

export async function loadOrganizationBrandSettings({ supabase, organization }: OrganizationContext): Promise<OrganizationBrandSettings> {
    const { data, error } = await readOrganization(supabase, organization.id)
    if (error || !data) throw new Error(error?.message ?? 'The organization could not be read')
    return brandSettingsOf(data)
}

function fieldsOf(formData: FormData): BrandFields {
    const text = (key: keyof BrandFields) => String(formData.get(key) ?? '').trim()
    return { name: text('name'), color: text('color'), supportEmail: text('supportEmail'), docsUrl: text('docsUrl'), termsUrl: text('termsUrl'), privacyUrl: text('privacyUrl'), billingUrl: text('billingUrl') }
}

// The library as the page left it: `coworkerImages` lists `{ id, name }` in order, an id of the saved
// library, or a new one with the `url` uploadOrganizationCoworkerImageAction hosted it at.
// `chiefOfStaffImage` is such a url, or `initials` to go back to them.
const libraryDraftSchema = z.array(z.object({ id: z.string().min(1).max(64), name: z.string().trim().max(40), url: z.string().max(500).optional() })).max(COWORKER_IMAGE_LIMIT)

type BrandImages = Pick<OrganizationUpdate, 'icon_url' | 'coworker_images' | 'chief_of_staff_image_url' | 'wordmark_light_url' | 'wordmark_dark_url' | 'sign_in_panel' | 'sign_in_image_url'>

// `wordmarkLight`, `wordmarkDark` and `signInImage` are each an address hosted in its folder, the one
// already saved, or empty to take it away; left out, it stays as it is. `signInPanel` is its kind.
function imagesOf({ supabase, organization }: OrganizationContext, formData: FormData): BrandImages {
    const hosted = (folder: OrganizationImageFolder, url: string) => {
        if (!isHostedOrganizationImage(supabase, organization.id, folder, url)) throw new AppError('invalidRequest')
        return url
    }
    const changes: BrandImages = {}
    if (formData.get('iconRemoved') === 'true' && !formData.get('icon')) changes.icon_url = null
    const library = formData.get('coworkerImages')
    if (typeof library === 'string') {
        const saved = new Map(parseCoworkerImageLibrary(organization.coworker_images).map(image => [image.id, image]))
        changes.coworker_images = libraryDraftSchema.parse(JSON.parse(library)).flatMap(({ id, name, url }): OrganizationCoworkerImage[] => {
            const kept = saved.get(id)
            if (kept) return [{ ...kept, name }]
            return url ? [{ id: randomUuid(), name, url: hosted('library', url) }] : []
        })
    }
    const chiefOfStaff = formData.get('chiefOfStaffImage')
    if (chiefOfStaff === 'initials') changes.chief_of_staff_image_url = null
    else if (typeof chiefOfStaff === 'string' && chiefOfStaff) changes.chief_of_staff_image_url = hosted('chief-of-staff', chiefOfStaff)

    const picture = (key: string, folder: OrganizationImageFolder, saved: string | null) => {
        const value = formData.get(key)
        if (typeof value !== 'string') return undefined
        return !value ? null : value === saved ? saved : hosted(folder, value)
    }
    const light = picture('wordmarkLight', 'wordmark', organization.wordmark_light_url)
    if (light !== undefined) changes.wordmark_light_url = light
    const dark = picture('wordmarkDark', 'wordmark', organization.wordmark_dark_url)
    if (dark !== undefined) changes.wordmark_dark_url = dark
    const signInImage = picture('signInImage', 'sign-in', organization.sign_in_image_url)
    if (signInImage !== undefined) changes.sign_in_image_url = signInImage
    const panel = formData.get('signInPanel')
    if (panel !== null) changes.sign_in_panel = signInPanelKindSchema.parse(panel)
    return changes
}

// The fields of the page, `icon` when another one was picked or `iconRemoved` when the saved one goes, and the pictures.
export async function updateOrganizationBrand(ctx: OrganizationContext, formData: FormData): Promise<void> {
    const icon = formData.get('icon')
    await saveOrganizationBrand(ctx, fieldsOf(formData), icon instanceof File ? icon : null, imagesOf(ctx, formData))
}

// Every field, an empty one cleared: what the console's page and the API both write.
export async function saveOrganizationBrand({ supabase, organization }: OrganizationContext, fields: BrandFields, icon: File | null = null, images: BrandImages = {}): Promise<void> {
    if (Object.keys(brandProblems(fields)).length > 0) throw new AppError('brandInvalid')

    const iconUrl = icon ? await hostIcon(supabase, organization.id, icon) : null
    const { error } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({
            name: fields.name,
            color: fields.color ? normalizeHex(fields.color) : null,
            support_email: fields.supportEmail || null,
            docs_url: fields.docsUrl || null,
            terms_url: fields.termsUrl || null,
            privacy_url: fields.privacyUrl || null,
            billing_url: fields.billingUrl || null,
            ...(iconUrl ? { icon_url: iconUrl } : {}),
            ...images,
        })
        .eq('id', organization.id)
    if (error) throw new Error(error.message)
    forgetOrganizationBrands()
}

// Saved on its own, at once. Turned off, it erases every password its clients set (a trigger of the
// table): Supabase would sign them in anywhere otherwise.
export async function setOrganizationPasswordSignIn({ supabase, organization }: OrganizationContext, on: boolean): Promise<void> {
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ password_sign_in: on }).eq('id', organization.id)
    if (error) throw new Error(error.message)
}

// A PNG at the size of an installed app: what a mail client and a phone's home screen both draw. Named
// after its content: the same icon saved twice is one file, and its address never changes.
// `folder`: the organization's id, or `start/<userId>` for the icon an agency picks before its organization
// exists, which the organization keeps where it is once opened.
export async function hostIcon(supabase: SupabaseClient<Database>, folder: string, file: File): Promise<string> {
    if (!LOGO_ACCEPT.split(',').includes(file.type)) throw new AppError('chooseImage')
    if (file.size > LOGO_MAX_BYTES) throw new AppError('imageTooLarge', { max: LOGO_MAX_BYTES / (1024 * 1024) })
    const bytes = await drawIcon(await rasterizeVectorLogo(new Uint8Array(await file.arrayBuffer()), BRAND_ICON_MIN))

    await supabase.storage.createBucket(ICON_BUCKET, { public: true }).catch(() => {})
    const path = `${folder}/${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.png`
    const { error } = await supabase.storage.from(ICON_BUCKET).upload(path, bytes, { contentType: 'image/png', cacheControl: IMMUTABLE_CACHE_CONTROL, upsert: true })
    if (error) throw new Error(error.message)
    return supabase.storage.from(ICON_BUCKET).getPublicUrl(path).data.publicUrl
}

async function drawIcon(bytes: Uint8Array): Promise<Uint8Array> {
    const read = await (await safeSharp(Buffer.from(bytes))).metadata().catch(() => null)
    if (!read || !['png', 'jpeg', 'webp'].includes(read.format ?? '') || !read.width || !read.height) throw new AppError('imageUnreadable')
    if (read.width !== read.height) throw new AppError('brandIconNotSquare')
    if (read.width < BRAND_ICON_MIN) throw new AppError('brandIconTooSmall', { min: BRAND_ICON_MIN })
    const drawn = await (await safeSharp(Buffer.from(bytes)))
        .rotate()
        .resize(BRAND_ICON_MIN, BRAND_ICON_MIN)
        .png()
        .toBuffer()
        .catch(() => null)
    if (!drawn) throw new AppError('imageUnreadable')
    return new Uint8Array(drawn)
}
