import { track } from '@rerun/analytics/client'
import { COWORKER_IMAGE_LIMIT, type OrganizationCoworkerImage, type SignInPanel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import type { BrandPictures } from '@/ee/services/organization-settings.service'
import { useErrorText } from '@/hooks/useErrorText'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

import { coworkerImageProblem } from '../input'
import type { WordmarkSide } from '../WordmarkField'
import { librarySignature, nameOfFile, picturesOf, picturesOut, type CoworkerImagesDraft, type DraftImage, type DraftPicture, type DraftPictures } from './draft-pictures'

export type SavedPictures = { coworkerImages: OrganizationCoworkerImage[]; chiefOfStaffImageUrl: string | null; pictures: BrandPictures }

type Slot = 'full_logo_light' | 'full_logo_dark' | 'signin_image' | 'coworker_image' | 'chief_of_staff_image'
type Problems = { wordmark: string | null; signIn: string | null; images: string | null }

const NO_PROBLEM: Problems = { wordmark: null, signIn: null, images: null }
const REFUSED_AS = { type: 'wrong_type', tooLarge: 'too_large' } as const

// Every picture of the page but the logo, between two saves. `onEdit` runs on each change.
export function usePictureDraft({ coworkerImages, chiefOfStaffImageUrl, pictures: saved }: SavedPictures, onEdit: () => void) {
    const t = useTranslations('organization.brand')
    const errorText = useErrorText()
    const savedImages: DraftImage[] = coworkerImages.map(({ id, name, url }) => ({ id, name, url }))
    const savedPictures = picturesOf(saved)
    const [images, setImages] = useState(savedImages)
    const [chiefOfStaff, setChiefOfStaff] = useState<{ file: File; url: string } | 'initials' | null>(null)
    const [pictures, setPictures] = useState(savedPictures)
    const [problems, setProblems] = useState(NO_PROBLEM)
    const refuse = (patch: Partial<Problems>) => setProblems(current => ({ ...current, ...patch }))

    // Every address made for a picked picture lives as long as the page: a removed image can come back
    // with Discard.
    const pickedUrls = useRef<string[]>([])
    useEffect(() => () => pickedUrls.current.forEach(url => URL.revokeObjectURL(url)), [])
    const urlOf = (file: File) => {
        const url = URL.createObjectURL(file)
        pickedUrls.current.push(url)
        return url
    }

    // Why a picture is refused, counted under its place, or null.
    const problemOf = (file: File, slot: Slot, accept?: string) => {
        const problem = coworkerImageProblem(file, accept)
        if (!problem) return null
        track('brand_upload_rejected', { slot, reason: REFUSED_AS[problem] })
        if (problem === 'type' && accept === LOGO_ACCEPT) return t('iconProblems.type')
        return t(`images.problems.${problem}`, { name: file.name, max: LOGO_MAX_BYTES / (1024 * 1024) })
    }

    const addImages = (files: File[]) => {
        onEdit()
        const room = Math.max(0, COWORKER_IMAGE_LIMIT - images.length)
        const refusals = files.map(file => problemOf(file, 'coworker_image'))
        const valid = files.filter((_, index) => !refusals[index])
        if (valid.length > room) track('brand_upload_rejected', { slot: 'coworker_image', reason: 'limit' })
        refuse({ images: refusals.find(Boolean) ?? (valid.length > room ? errorText({ code: 'coworkerImageLimit', params: { max: COWORKER_IMAGE_LIMIT } }) : null) })
        const stamp = Date.now().toString(36)
        setImages(current => [...current, ...valid.slice(0, room).map((file, index) => ({ id: `new-${stamp}-${index}`, name: nameOfFile(file), url: urlOf(file), file }))])
    }
    const pickChiefOfStaff = (file: File | null) => {
        onEdit()
        if (!file) return setChiefOfStaff(chiefOfStaffImageUrl ? 'initials' : null)
        const problem = problemOf(file, 'chief_of_staff_image')
        refuse({ images: problem })
        if (!problem) setChiefOfStaff({ file, url: urlOf(file) })
    }

    const change = (patch: Partial<DraftPictures>) => {
        onEdit()
        setPictures(current => ({ ...current, ...patch }))
    }
    const changeWordmark = (side: WordmarkSide, picture: DraftPicture) => change(side === 'light' ? { light: picture } : { dark: picture })
    const pickWordmark = (side: WordmarkSide, file: File) => {
        const problem = problemOf(file, `full_logo_${side}`, LOGO_ACCEPT)
        refuse({ wordmark: problem })
        if (!problem) changeWordmark(side, { url: urlOf(file), file })
    }
    const clearWordmark = (side: WordmarkSide) => {
        refuse({ wordmark: null })
        changeWordmark(side, null)
    }
    // Going back to the icon drops both versions.
    const pickWordmarkStyle = (full: boolean) => {
        refuse({ wordmark: null })
        change(full ? { full } : { full, light: null, dark: null })
    }
    const pickSignInPanel = (kind: SignInPanel['kind']) => {
        refuse({ signIn: null })
        change({ panel: kind })
    }
    const pickSignInImage = (file: File) => {
        const problem = problemOf(file, 'signin_image')
        refuse({ signIn: problem })
        if (!problem) change({ panel: 'image', image: { url: urlOf(file), file } })
    }

    const moved = (next: DraftPicture, before: DraftPicture) => next?.url !== before?.url
    const libraryChanged = librarySignature(images) !== librarySignature(savedImages)
    const changed = [
        ...(moved(pictures.light, savedPictures.light) ? ['full_logo_light'] : []),
        ...(moved(pictures.dark, savedPictures.dark) ? ['full_logo_dark'] : []),
        ...(pictures.panel !== savedPictures.panel || moved(pictures.image, savedPictures.image) ? ['signin_panel'] : []),
        ...(libraryChanged ? ['coworker_images'] : []),
        ...(chiefOfStaff ? ['chief_of_staff_image'] : []),
    ]
    const signInPanel: SignInPanel = pictures.panel === 'image' ? { kind: 'image', url: pictures.image?.url ?? null } : { kind: pictures.panel }
    const picturesChanged = changed.some(name => name.startsWith('full_logo') || name === 'signin_panel')
    const libraryOut: CoworkerImagesDraft = { library: images.map(({ id, name, file }) => ({ id, name: name.trim(), file })), chiefOfStaff: chiefOfStaff === 'initials' ? 'initials' : (chiefOfStaff?.file ?? null) }

    return {
        images,
        chiefOfStaffUrl: chiefOfStaff === 'initials' ? null : (chiefOfStaff?.url ?? chiefOfStaffImageUrl),
        full: pictures.full,
        wordmark: { light: pictures.light?.url ?? null, dark: pictures.dark?.url ?? null },
        signInPanel,
        signInImageUrl: pictures.image?.url ?? null,
        problems,
        changed,
        // What a save writes, null for what did not change.
        imagesOut: libraryChanged || chiefOfStaff ? libraryOut : null,
        picturesOut: picturesChanged ? picturesOut(pictures) : null,
        addImages,
        renameImage: (id: string, name: string) => {
            onEdit()
            setImages(current => current.map(image => (image.id === id ? { ...image, name } : image)))
        },
        removeImage: (id: string) => {
            onEdit()
            setImages(current => current.filter(image => image.id !== id))
        },
        pickChiefOfStaff,
        pickWordmark,
        clearWordmark,
        pickWordmarkStyle,
        pickSignInPanel,
        pickSignInImage,
        // Back to what is saved.
        reset: () => {
            setImages(savedImages)
            setChiefOfStaff(null)
            setPictures(savedPictures)
            setProblems(NO_PROBLEM)
        },
    }
}

