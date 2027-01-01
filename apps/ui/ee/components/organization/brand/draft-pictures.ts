import { hasWordmark, type SignInPanel } from '@rerun/contracts'

import type { BrandPictures } from '@/ee/services/organization-settings.service'

// What a save writes of the coworker images: the library in its order, an image added carrying its
// file, and the Chief of Staff's new picture, `initials` to go back to them, null for no change.
export type CoworkerImagesDraft = { library: { id: string; name: string; file?: File }[]; chiefOfStaff: File | 'initials' | null }

// What a save writes of the full logo and the sign-in half: each picture a file to host, the address
// already saved, or null to take it away.
export type BrandPicturesDraft = { wordmarkLight: File | string | null; wordmarkDark: File | string | null; signInPanel: SignInPanel['kind']; signInImage: File | string | null }

// A picture added and not saved yet: its file, and an address of this page to show it.
export type DraftImage = { id: string; name: string; url: string; file?: File }

export type DraftPicture = { url: string; file?: File } | null

// `full`: the full logo is picked, its versions given or not yet.
export type DraftPictures = { full: boolean; light: DraftPicture; dark: DraftPicture; panel: SignInPanel['kind']; image: DraftPicture }

const savedPicture = (url: string | null): DraftPicture => (url ? { url } : null)

export const picturesOf = ({ wordmarkLight, wordmarkDark, signInPanel, signInImageUrl }: BrandPictures): DraftPictures => ({
    full: hasWordmark({ wordmark: { light: wordmarkLight, dark: wordmarkDark } }),
    light: savedPicture(wordmarkLight),
    dark: savedPicture(wordmarkDark),
    panel: signInPanel,
    image: savedPicture(signInImageUrl),
})

const pictureOut = (picture: DraftPicture) => picture?.file ?? picture?.url ?? null

export const picturesOut = ({ light, dark, panel, image }: DraftPictures): BrandPicturesDraft => ({ wordmarkLight: pictureOut(light), wordmarkDark: pictureOut(dark), signInPanel: panel, signInImage: pictureOut(image) })

export const librarySignature = (images: { id: string; name: string }[]) => JSON.stringify(images.map(({ id, name }) => [id, name.trim()]))

export const nameOfFile = (file: File) => file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40)
