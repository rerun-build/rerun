import { track } from '@rerun/analytics/client'
import { normalizeHex, type Brand } from '@rerun/contracts'
import { useState } from 'react'

import { useErrorText } from '@/hooks/useErrorText'

import { brandProblems } from '../input'
import type { BrandFields, ConsoleResult } from '../types'
import type { BrandPicturesDraft, CoworkerImagesDraft } from './draft-pictures'
import { useLogoDraft, type LogoDraft } from './useLogoDraft'
import { usePictureDraft, type SavedPictures } from './usePictureDraft'

export type SavedBrand = SavedPictures & {
    fields: BrandFields
    // The brand its previews start from.
    brand: Brand
    iconUrl: string | null
}

// `color` is a full hex or an empty string, the other fields are trimmed. `icon`: a new one, or `removed`. `changed`
// names what moved.
export type SaveBrand = (fields: BrandFields, icon: File | 'removed' | null, images: CoworkerImagesDraft | null, pictures: BrandPicturesDraft | null, changed: string[]) => Promise<ConsoleResult>

const CHANGED_AS: Record<keyof BrandFields, string> = { name: 'name', color: 'color', supportEmail: 'support_email', docsUrl: 'docs_url', termsUrl: 'terms_url', privacyUrl: 'privacy_url', billingUrl: 'payment_url' }
const KEYS = Object.keys(CHANGED_AS) as (keyof BrandFields)[]

// What a save would write, to tell a real change from a space typed after the name or a color written another way.
const cleaned = (fields: BrandFields): BrandFields => ({
    name: fields.name.trim(),
    color: normalizeHex(fields.color) ?? fields.color.trim(),
    supportEmail: fields.supportEmail.trim(),
    docsUrl: fields.docsUrl.trim(),
    termsUrl: fields.termsUrl.trim(),
    privacyUrl: fields.privacyUrl.trim(),
    billingUrl: fields.billingUrl.trim(),
})

// What the Brand page holds between two saves. It starts again from what is saved when that changes.
export function useBrandDraft({ fields: saved, brand, iconUrl, ...savedPictures }: SavedBrand, onSave: SaveBrand) {
    const errorText = useErrorText()
    const [fields, setFields] = useState(saved)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const edited = () => setError(null)
    const set = (key: keyof BrandFields, value: string) => {
        edited()
        setFields(current => ({ ...current, [key]: value }))
    }
    const picked = useLogoDraft(iconUrl, color => set('color', color))
    const logo: LogoDraft = {
        ...picked,
        pick: file => {
            edited()
            return picked.pick(file)
        },
        remove: () => {
            edited()
            picked.remove()
        },
    }
    const pictures = usePictureDraft(savedPictures, edited)

    const savedKey = JSON.stringify([saved, savedPictures])
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setFields(saved)
        pictures.reset()
    }

    const clean = cleaned(fields)
    const before = cleaned(saved)
    const changed = [...(logo.change ? ['icon'] : []), ...KEYS.filter(key => clean[key] !== before[key]).map(key => CHANGED_AS[key]), ...pictures.changed]
    const dirty = changed.length > 0
    const problems = brandProblems(fields)
    const color = normalizeHex(fields.color)

    const save = async () => {
        if (!dirty || saving) return
        const [refused] = Object.keys(problems) as (keyof BrandFields)[]
        if (refused) return track('brand_save_failed', { error: 'validation', field: CHANGED_AS[refused] })
        setSaving(true)
        setError(null)
        const result = await onSave({ ...clean, color: color ?? '' }, logo.change, pictures.imagesOut, pictures.picturesOut, changed)
        setSaving(false)
        if (result.ok) logo.settle()
        else setError(errorText(result))
    }
    const discard = () => {
        setFields(saved)
        logo.discard()
        pictures.reset()
        setError(null)
    }

    const { wordmark, signInPanel, chiefOfStaffUrl } = pictures
    // The brand its clients would see.
    const shown: Brand = { ...brand, name: clean.name || saved.name, iconUrl: logo.url, wordmark, signInPanel, color, chiefOfStaffImageUrl: chiefOfStaffUrl, supportEmail: clean.supportEmail || null }

    return { fields, set, logo, pictures, color, shown, problems, changed, dirty, saving, error, save, discard }
}

export type BrandDraftState = ReturnType<typeof useBrandDraft>
