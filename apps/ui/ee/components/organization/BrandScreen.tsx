'use client'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'

import { loadOrganizationBrandAction, updateOrganizationBrandAction, uploadOrganizationCoworkerImageAction } from '@/ee/actions/organization.actions'
import { setOrganizationPasswordSignInAction } from '@/ee/actions/organization-password.actions'
import type { OrganizationImageFolder } from '@/ee/services/organization-coworker-images.service'
import type { OrganizationBrandSettings } from '@/ee/services/organization-settings.service'

import { BrandView, type BrandPicturesDraft, type CoworkerImagesDraft } from './BrandView'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import type { BrandFields } from './types'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

// The pictures of a save, each hosted in its own call before the save names them by their address.
type HostedImages = { library: { id: string; name: string; url?: string }[]; chiefOfStaff: string | null }

async function hostImage(folder: OrganizationImageFolder, file: File) {
    const form = new FormData()
    form.append('folder', folder)
    form.append('image', file)
    return uploadOrganizationCoworkerImageAction(form)
}

async function hostImages({ library, chiefOfStaff }: CoworkerImagesDraft) {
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
async function hostPictures({ wordmarkLight, wordmarkDark, signInPanel, signInImage }: BrandPicturesDraft) {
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

function formOf(fields: BrandFields, icon: File | null, images: HostedImages | null, pictures: Record<string, string> | null): FormData {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    if (icon) form.append('icon', icon)
    if (images) {
        form.append('coworkerImages', JSON.stringify(images.library))
        if (images.chiefOfStaff) form.append('chiefOfStaffImage', images.chiefOfStaff)
    }
    for (const [key, value] of Object.entries(pictures ?? {})) form.append(key, value)
    return form
}

export function BrandScreen({ initial }: { initial: OrganizationBrandSettings }) {
    const router = useRouter()
    const { brand } = useConsole()
    const block = useWriteBlock('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationBrandAction)
    const { submit, change } = useConsoleChange(reload)
    const { passwordSignIn, ...settings } = data
    const t = useTranslations('organization.brand.signIn.password.off')
    // What the switch shows while its change is under way.
    const [passwordShown, setPasswordShown] = useState<boolean | null>(null)
    const [confirmingOff, setConfirmingOff] = useState(false)

    const setPasswordSignIn = async (on: boolean) => {
        setPasswordShown(on)
        await change(() => setOrganizationPasswordSignInAction(on))
        setPasswordShown(null)
    }

    return (
        <>
            <BrandView
                {...settings}
                brand={brand}
                block={block}
                passwordSignIn={{ on: passwordShown ?? passwordSignIn, onChange: on => (on ? void setPasswordSignIn(true) : setConfirmingOff(true)) }}
                onSave={async (fields, icon, images, pictures) => {
                    const result = await submit(async () => {
                        const hosted = images && (await hostImages(images))
                        if (hosted && !hosted.ok) return hosted
                        const hostedPictures = pictures && (await hostPictures(pictures))
                        if (hostedPictures && !hostedPictures.ok) return hostedPictures
                        return updateOrganizationBrandAction(formOf(fields, icon, hosted, hostedPictures && hostedPictures.hosted))
                    })
                    // The console wears the brand too.
                    if (result.ok) router.refresh()
                    return result
                }}
            />
            <ConfirmDialog
                open={confirmingOff}
                onOpenChange={setConfirmingOff}
                title={t('title')}
                description={t('description')}
                confirmLabel={t('confirm')}
                onConfirm={() => {
                    setConfirmingOff(false)
                    void setPasswordSignIn(false)
                }}
            />
        </>
    )
}
